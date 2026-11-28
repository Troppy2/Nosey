"""Pattern Trails fights (spec-pattern-trails-rpg.md sections 2 to 5): one enemy per
path, fought in rounds of random problems from the path's pool, with hearts, XP,
helpers, cosmetics and characters. The server decides hearts, rounds and XP with
rpg_rules.py; the client only shows them. Stateless, instantiated per request.

Results are client reported (same trust gap as the rest of Pattern Trails; fine for
beta). Rewards are pacing and status only: nothing here ever reveals an answer.
"""
from __future__ import annotations

import json
import random
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.lc_sync import LCCustomProblem
from src.models.pattern_trail import PTFight, PTFightRound, PTRedo, PTSubtopic, PTUserPool, PTXPEvent
from src.schemas.leetcode_schema import LCGeneratedCustomProblem
from src.schemas.pattern_trails_schema import (
    PTCatalogEntry,
    PTEnemy,
    PTFighter,
    PTFightOut,
    PTFightSubmitResponse,
    PTHelperUseResponse,
    PTPlayerOut,
    PTRewardsOut,
    PTRoundProblem,
)
from src.services.pattern_trails import rpg_items, rpg_player, rpg_rules
from src.services.pattern_trails.service import (
    PatternTrailService,
    TrailConflict,
    _aware,
    _cues,
    _utcnow,
    rewards_out,
    round_plan_of,
)
from src.services.pattern_trails.trails import enemy_info
from src.utils.exceptions import ResourceNotFoundException

WON = "won"
RETREAT = "retreat"
CUSTOM_PREFIX = "custom-trail"


class FightService:
    def __init__(self) -> None:
        self.trails = PatternTrailService()

    # ── Loading ───────────────────────────────────────────────────────────────

    async def _owned_fight(self, session: AsyncSession, user_id: int, fight_id: int) -> PTFight:
        fight = (
            await session.execute(select(PTFight).where(PTFight.id == fight_id, PTFight.user_id == user_id))
        ).scalar_one_or_none()
        if fight is None:
            raise ResourceNotFoundException("Fight")
        return fight

    def _open(self, fight: PTFight) -> None:
        if fight.defeated_at is not None:
            raise TrailConflict("This fight is over.")

    async def _pool(self, session: AsyncSession, user_id: int, content, sub: PTSubtopic) -> tuple[dict[str, list[str]], set[str]]:
        """The path's pool by difficulty: real problems, then this user's verified
        Kojo-made ones. Returns (pool, slugs made by Kojo)."""
        pool: dict[str, list[str]] = {d: [] for d in rpg_rules.DIFFICULTIES}
        for row in content.problems_by_subtopic.get(sub.id, []):
            pool.setdefault(rpg_rules.normalize_difficulty(row.difficulty), []).append(row.problem_slug)
        kojo = (
            await session.execute(
                select(PTUserPool).where(PTUserPool.user_id == user_id, PTUserPool.subtopic_id == sub.id)
            )
        ).scalars().all()
        made = set()
        for row in kojo:
            pool.setdefault(rpg_rules.normalize_difficulty(row.difficulty), []).append(row.problem_slug)
            made.add(row.problem_slug)
        return pool, made

    async def _seen(self, session: AsyncSession, user_id: int) -> set[str]:
        return set(
            (
                await session.execute(select(PTFightRound.problem_slug).where(PTFightRound.user_id == user_id))
            ).scalars().all()
        )

    async def _met_in_fight(self, session: AsyncSession, fight_id: int) -> set[str]:
        """Problems this fight already used: rounds won, and problems a retreat sent
        to the rematch list. A fight never draws one of them again."""
        return set(
            (
                await session.execute(select(PTFightRound.problem_slug).where(PTFightRound.fight_id == fight_id))
            ).scalars().all()
        )

    def _plan(self, fight: PTFight) -> tuple[str, ...]:
        try:
            raw = json.loads(fight.round_plan_json or "[]")
        except (TypeError, ValueError):
            raw = []
        return rpg_rules.round_plan(raw if isinstance(raw, list) else [])

    def _override_s(self, content, sub: PTSubtopic, slug: str) -> Optional[int]:
        row = next((r for r in content.problems_by_subtopic.get(sub.id, []) if r.problem_slug == slug), None)
        return row.time_limit_s if row else None

    async def _draw(
        self,
        session: AsyncSession,
        fight: PTFight,
        content,
        sub: PTSubtopic,
        now: datetime,
        *,
        exclude: tuple[str, ...] = (),
        rng: Optional[random.Random] = None,
        allow_reuse: bool = False,
    ) -> Optional[str]:
        """Draw the running round's problem. None = the pool is used up: the round
        waits on Kojo (or, with allow_reuse, a real problem is met again)."""
        plan = self._plan(fight)
        rng = rng or random.Random()
        pool, _ = await self._pool(session, fight.user_id, content, sub)
        pick = rpg_rules.next_round_problem(
            pool, plan, fight.round_index,
            won_in_fight=await self._met_in_fight(session, fight.id),
            seen=await self._seen(session, fight.user_id),
            exclude=exclude,
            rng=rng,
        )
        difficulty = plan[fight.round_index]
        if pick is None and allow_reuse:
            real = [r.problem_slug for r in content.problems_by_subtopic.get(sub.id, [])
                    if rpg_rules.normalize_difficulty(r.difficulty) == difficulty]
            fresh = [slug for slug in real if slug not in exclude]
            choices = sorted(fresh or real)
            pick = rng.choice(choices) if choices else None
        effects = await rpg_player.effects_for(session, fight.user_id, fight.character_key, boss=False)
        fight.current_problem_slug = pick
        fight.current_difficulty = difficulty
        fight.current_time_limit_s = rpg_rules.time_limit_s(
            difficulty, self._override_s(content, sub, pick) if pick else None, clock_bonus=effects.clock_bonus
        )
        fight.round_submits = 0
        fight.round_best_pct = 0
        fight.extra_time_s = 0
        fight.round_started_at = now if pick else None
        return pick

    # ── Serializer ────────────────────────────────────────────────────────────

    async def fight_out(self, session: AsyncSession, content, fight: PTFight) -> PTFightOut:
        sub = content.subtopic_by_id[fight.subtopic_id]
        topic = content.topic_by_id[sub.topic_id]
        plan = self._plan(fight)
        key, name, tier = enemy_info(sub.enemy_key)
        fighter = rpg_player.character(fight.character_key)
        pool, made = await self._pool(session, fight.user_id, content, sub)
        problem: Optional[PTRoundProblem] = None
        if fight.current_problem_slug:
            problem = PTRoundProblem(
                slug=fight.current_problem_slug,
                difficulty=fight.current_difficulty or plan[min(fight.round_index, len(plan) - 1)],
                time_limit_s=(fight.current_time_limit_s or 0) + (fight.extra_time_s or 0),
                source="kojo" if fight.current_problem_slug in made else "real",
            )
        defeated = fight.defeated_at is not None
        prefetch = False
        if not defeated:
            prefetch = rpg_rules.should_prefetch(
                pool, plan, fight.round_index,
                seen=await self._seen(session, fight.user_id),
                won_in_fight=await self._met_in_fight(session, fight.id),
            )
        helpers = rpg_player.helper_counts((await rpg_player.inventory(session, fight.user_id)).values())
        return PTFightOut(
            id=fight.id,
            subtopic_slug=sub.slug,
            subtopic_title=sub.title,
            topic_slug=topic.slug,
            enemy=PTEnemy(key=key, name=name, tier=tier),
            fighter=PTFighter(key=fighter.key, name=fighter.name, sprite=fighter.sprite),
            round_plan=list(plan),
            round_index=fight.round_index,
            rounds=len(plan),
            hearts=fight.hearts,
            max_hearts=fight.max_hearts,
            shield=bool(fight.shield),
            refight=bool(fight.refight),
            problem=problem,
            round_submits=fight.round_submits or 0,
            round_best_pct=fight.round_best_pct or 0,
            extra_time_s=fight.extra_time_s or 0,
            round_started_at=_aware(fight.round_started_at),
            retreats=fight.retreats or 0,
            defeated=defeated,
            defeated_at=_aware(fight.defeated_at),
            needs_kojo_problem=not defeated and fight.current_problem_slug is None,
            prefetch_kojo=prefetch,
            helpers={k: v for k, v in helpers.items() if v > 0},
        )

    # ── Start / resume ────────────────────────────────────────────────────────

    async def start(
        self, session: AsyncSession, user_id: int, slug: str, rng: Optional[random.Random] = None
    ) -> PTFightOut:
        now = _utcnow()
        content = await self.trails._content(session)
        sub = await self.trails._subtopic(content, slug)
        progress = await self.trails._progress(session, user_id, content)
        if not content.fought(sub.id):
            raise TrailConflict("This path has no fight yet.")
        if not progress.open[sub.id]:
            raise TrailConflict("Finish the earlier paths first.")
        if sub.id not in progress.lessons:
            raise TrailConflict("Watch the lesson first.")
        existing = progress.open_fights.get(sub.id)
        if existing is not None:
            return await self.fight_out(session, content, existing)

        row = await rpg_player.player(session, user_id)
        effects = await rpg_player.effects_for(session, user_id, row.character_key, boss=False)
        hearts = rpg_rules.max_hearts(effects)
        fight = PTFight(
            user_id=user_id,
            subtopic_id=sub.id,
            round_plan_json=json.dumps(list(round_plan_of(sub))),
            round_index=0,
            hearts=hearts,
            max_hearts=hearts,
            shield=False,
            character_key=rpg_player.character(row.character_key).key,
            refight=sub.id in progress.defeated,
            round_submits=0,
            round_best_pct=0,
            extra_time_s=0,
            retreats=0,
            started_at=now,
        )
        session.add(fight)
        try:
            await session.flush()
            await self._draw(session, fight, content, sub, now, rng=rng)
            await session.commit()
        except IntegrityError:
            # A second tab started the same fight first: resume that one.
            await session.rollback()
            progress = await self.trails._progress(session, user_id, content)
            existing = progress.open_fights.get(sub.id)
            if existing is None:
                raise
            return await self.fight_out(session, content, existing)
        return await self.fight_out(session, content, fight)

    async def get(self, session: AsyncSession, user_id: int, fight_id: int) -> PTFightOut:
        fight = await self._owned_fight(session, user_id, fight_id)
        content = await self.trails._content(session)
        return await self.fight_out(session, content, fight)

    # ── Submit ────────────────────────────────────────────────────────────────

    async def submit(
        self,
        session: AsyncSession,
        user_id: int,
        fight_id: int,
        *,
        accepted: bool,
        cases_passed: int,
        cases_total: int,
        seconds: int,
        tz_offset_minutes: int,
        rng: Optional[random.Random] = None,
    ) -> PTFightSubmitResponse:
        now = _utcnow()
        fight = await self._owned_fight(session, user_id, fight_id)
        self._open(fight)
        if not fight.current_problem_slug:
            raise TrailConflict("Kojo is still writing this round's problem.")
        content = await self.trails._content(session)
        sub = content.subtopic_by_id[fight.subtopic_id]
        before = await self.trails._progress(session, user_id, content)
        gate_was_open = self.trails._topic_finished(content, before, sub.topic_id)

        plan = self._plan(fight)
        slug = fight.current_problem_slug
        difficulty = fight.current_difficulty or plan[fight.round_index]
        limit = (fight.current_time_limit_s or rpg_rules.time_limit_s(difficulty)) + (fight.extra_time_s or 0)
        fight.round_submits = (fight.round_submits or 0) + 1
        pct = 100 if accepted else int(round(rpg_rules.damage_share(cases_passed, cases_total) * 100))
        fight.round_best_pct = max(fight.round_best_pct or 0, pct)

        row = await rpg_player.player(session, user_id)
        rewards = rpg_player.start_rewards(row)
        rematch: Optional[PTRedo] = None
        hearts_lost = 0
        shield_used = False
        over = False

        if accepted:
            effects = await rpg_player.effects_for(session, user_id, fight.character_key, boss=False)
            over = rpg_rules.over_time(seconds, limit)
            first_try = fight.round_submits == 1
            xp = rpg_rules.round_xp(difficulty, seconds, limit, first_try=first_try, xp_boost=effects.xp_boost)
            paid = await rpg_player.award_xp(
                session, row, rewards, kind="round", source_id=f"{fight.id}:{fight.round_index}", xp=xp
            )
            session.add(PTFightRound(
                fight_id=fight.id, user_id=user_id, round_index=fight.round_index, problem_slug=slug,
                difficulty=difficulty, result=WON, seconds=seconds, first_try=first_try, over_time=over, xp=paid,
            ))
            row.rounds_won = (row.rounds_won or 0) + 1
            row.first_try_wins = (row.first_try_wins or 0) + (1 if first_try else 0)
            await self.trails._count_solved(session, user_id, slug, now, tz_offset_minutes)
            if over:
                rematch = await self.trails._schedule_redo(session, user_id, slug, limit, now, last_result="slow")
            drop = rpg_rules.round_drop(row.rounds_since_drop or 0, row.drop_rotation or 0, effects,
                                        refight=bool(fight.refight))
            row.rounds_since_drop, row.drop_rotation = drop.rounds_since_drop, drop.rotation
            await rpg_player.add_helpers(session, user_id, drop.drops, effects, rewards)

            fight.round_index += 1  # an unused Second chance carries to the next round
            if fight.round_index >= len(plan):
                fight.defeated_at = now
                fight.current_problem_slug = None
                fight.round_started_at = None
                await rpg_player.award_xp(
                    session, row, rewards, kind="defeat", source_id=str(fight.id), xp=rpg_rules.defeat_xp()
                )
                result = "defeated"
            else:
                await session.flush()
                await self._draw(session, fight, content, sub, now, exclude=(slug,), rng=rng)
                result = "round_won"
        else:
            step = rpg_rules.wrong_submit(fight.hearts, bool(fight.shield))
            shield_used = step.shield_used
            hearts_lost = fight.hearts - step.hearts
            fight.hearts, fight.shield = step.hearts, step.shield
            if step.retreat:
                session.add(PTFightRound(
                    fight_id=fight.id, user_id=user_id, round_index=fight.round_index, problem_slug=slug,
                    difficulty=difficulty, result=RETREAT, seconds=seconds, first_try=False,
                ))
                rematch = await self.trails._schedule_redo(session, user_id, slug, limit, now, last_result="failed")
                fight.retreats = (fight.retreats or 0) + 1
                fight.hearts = fight.max_hearts
                await session.flush()
                await self._draw(session, fight, content, sub, now, exclude=(slug,), rng=rng)
                result = "retreat"
            else:
                result = "hit"

        await rpg_player.sync_unlocks(session, row, now, rewards)
        await session.commit()

        after = await self.trails._progress(session, user_id, content)
        next_opened: Optional[str] = None
        if result == "defeated" and not before.finished[sub.id]:
            siblings = content.subtopics_by_topic[sub.topic_id]
            index = siblings.index(sub)
            if index + 1 < len(siblings):
                next_opened = siblings[index + 1].slug
        return PTFightSubmitResponse(
            result=result,
            damage_pct=pct,
            hearts_lost=hearts_lost,
            shield_used=shield_used,
            over_time=over,
            rewards=rewards_out(rewards),
            rematch=self.trails._redo_out(rematch, content, now) if rematch else None,
            next_subtopic_opened=next_opened,
            gate_opened=not gate_was_open and self.trails._topic_finished(content, after, sub.topic_id),
            fight=await self.fight_out(session, content, fight),
        )

    # ── Kojo top-up ───────────────────────────────────────────────────────────

    async def kojo_request(
        self, session: AsyncSession, user_id: int, fight_id: int, *, prefetch: bool,
        rng: Optional[random.Random] = None,
    ) -> tuple[PTSubtopic, str, str, list[str]]:
        """What Kojo should write: (path, difficulty, seed problem slug, cues). The seed
        is a real problem of the path at that difficulty; Kojo reskins it."""
        rng = rng or random.Random()
        fight = await self._owned_fight(session, user_id, fight_id)
        self._open(fight)
        content = await self.trails._content(session)
        sub = content.subtopic_by_id[fight.subtopic_id]
        plan = self._plan(fight)
        if not prefetch:
            if fight.current_problem_slug:
                raise TrailConflict("This round already has a problem.")
            difficulty = plan[fight.round_index]
        else:
            pool, _ = await self._pool(session, user_id, content, sub)
            seen = await self._seen(session, user_id)
            won = await self._met_in_fight(session, fight.id)
            ahead = sorted(set(plan[fight.round_index:]), key=rpg_rules.DIFFICULTIES.index)
            difficulty = min(
                ahead, key=lambda d: rpg_rules.unseen_left(pool, d, seen=seen, won_in_fight=won)
            )
        real = [r.problem_slug for r in content.problems_by_subtopic.get(sub.id, [])]
        same = [r.problem_slug for r in content.problems_by_subtopic.get(sub.id, [])
                if rpg_rules.normalize_difficulty(r.difficulty) == difficulty]
        seeds = sorted(same or real)
        seed = rng.choice(seeds) if seeds else ""
        return sub, difficulty, seed, _cues(sub.cues_json)

    async def kojo_accept(
        self,
        session: AsyncSession,
        user_id: int,
        fight_id: int,
        *,
        difficulty: str,
        problem: LCGeneratedCustomProblem,
    ) -> PTFightOut:
        """A Kojo-made problem passed its own tests in the browser: save it to the
        user's custom problems and their pool for this path. If the running round
        is waiting for a problem of this difficulty, it becomes the round's problem."""
        now = _utcnow()
        fight = await self._owned_fight(session, user_id, fight_id)
        self._open(fight)
        if len(problem.test_cases) < 2:
            raise TrailConflict("That problem needs at least two tests.")
        content = await self.trails._content(session)
        sub = content.subtopic_by_id[fight.subtopic_id]
        topic = content.topic_by_id[sub.topic_id]
        slug = f"{CUSTOM_PREFIX}-{uuid.uuid4().hex}"
        session.add(LCCustomProblem(
            user_id=user_id,
            slug=slug,
            title=(problem.title or sub.title)[:300],
            topic=topic.slug[:120],
            subtopic=sub.title[:120],
            difficulty=difficulty,
            description=problem.description[:20000],
            url="",
            starter_code=problem.starter_code[:20000],
            test_cases_json=json.dumps([case.model_dump() for case in problem.test_cases]),
            is_archived=False,
            source="trail",
        ))
        session.add(PTUserPool(user_id=user_id, subtopic_id=sub.id, problem_slug=slug, difficulty=difficulty,
                               source="kojo"))
        plan = self._plan(fight)
        if fight.current_problem_slug is None and plan[fight.round_index] == difficulty:
            effects = await rpg_player.effects_for(session, user_id, fight.character_key, boss=False)
            fight.current_problem_slug = slug
            fight.current_difficulty = difficulty
            fight.current_time_limit_s = rpg_rules.time_limit_s(difficulty, clock_bonus=effects.clock_bonus)
            fight.round_submits = 0
            fight.round_best_pct = 0
            fight.extra_time_s = 0
            fight.round_started_at = now
        await session.commit()
        return await self.fight_out(session, content, fight)

    async def reuse_real(
        self, session: AsyncSession, user_id: int, fight_id: int, rng: Optional[random.Random] = None
    ) -> PTFightOut:
        """Kojo could not make a problem that passes its tests: meet a real one again."""
        now = _utcnow()
        fight = await self._owned_fight(session, user_id, fight_id)
        self._open(fight)
        content = await self.trails._content(session)
        if fight.current_problem_slug is None:
            sub = content.subtopic_by_id[fight.subtopic_id]
            if await self._draw(session, fight, content, sub, now, rng=rng, allow_reuse=True) is None:
                raise TrailConflict("This path has no problem of this difficulty.")
            await session.commit()
        return await self.fight_out(session, content, fight)

    # ── Write-up bonus ────────────────────────────────────────────────────────

    async def writeup_round(self, session: AsyncSession, user_id: int, fight_id: int, round_index: int) -> PTFightRound:
        """The won round a write-up is for, if its bonus is still unpaid (checked before
        Kojo grades, so no Kojo call is spent on a bonus that cannot pay)."""
        await self._owned_fight(session, user_id, fight_id)
        won = (
            await session.execute(
                select(PTFightRound).where(
                    PTFightRound.fight_id == fight_id,
                    PTFightRound.round_index == round_index,
                    PTFightRound.result == WON,
                )
            )
        ).scalar_one_or_none()
        if won is None:
            raise TrailConflict("Win the round first, then explain it.")
        paid = (
            await session.execute(
                select(PTXPEvent.id).where(
                    PTXPEvent.user_id == user_id, PTXPEvent.source_kind == "writeup", PTXPEvent.source_id == str(won.id)
                )
            )
        ).scalar_one_or_none()
        if paid is not None:
            raise TrailConflict("You already earned the bonus for this round.")
        return won

    async def pay_writeup(self, session: AsyncSession, user_id: int, won: PTFightRound) -> PTRewardsOut:
        now = _utcnow()
        row = await rpg_player.player(session, user_id)
        rewards = rpg_player.start_rewards(row)
        await rpg_player.award_xp(
            session, row, rewards, kind="writeup", source_id=str(won.id), xp=rpg_rules.writeup_xp(won.difficulty)
        )
        await rpg_player.sync_unlocks(session, row, now, rewards)
        await session.commit()
        return rewards_out(rewards)

    # ── Helpers ───────────────────────────────────────────────────────────────

    async def use_helper(
        self,
        session: AsyncSession,
        user_id: int,
        key: str,
        *,
        fight_id: Optional[int],
        redo_id: Optional[int],
        gate_attempt_id: Optional[int],
    ) -> PTHelperUseResponse:
        now = _utcnow()
        item = rpg_items.get(key)
        if item is None or item.kind != rpg_items.HELPER or not item.approved:
            raise ResourceNotFoundException("Helper")
        if gate_attempt_id is not None:
            raise TrailConflict("Helpers are off in boss fights.")
        effect = item.effects[0].type
        content = await self.trails._content(session)
        fight: Optional[PTFight] = None
        redo: Optional[PTRedo] = None
        if effect in ("extra_time", "shield_next_wrong"):
            if fight_id is None:
                raise TrailConflict("Use this in a fight.")
            fight = await self._owned_fight(session, user_id, fight_id)
            self._open(fight)
            if not fight.current_problem_slug:
                raise TrailConflict("Wait for the round's problem first.")
            if effect == "shield_next_wrong" and fight.shield:
                raise TrailConflict("Second chance is already up.")
        elif effect == "skip_rematch_wait":
            if redo_id is None:
                raise TrailConflict("Pick a waiting rematch.")
            redo = (
                await session.execute(
                    select(PTRedo).where(PTRedo.id == redo_id, PTRedo.user_id == user_id, PTRedo.retired_at.is_(None))
                )
            ).scalar_one_or_none()
            if redo is None:
                raise ResourceNotFoundException("Rematch")
            if _aware(redo.due_at) <= now:
                raise TrailConflict("This rematch is ready already.")
        else:
            raise TrailConflict("This helper cannot be used here.")

        if not await rpg_player.take_helper(session, user_id, key):
            raise TrailConflict("You have none left.")
        if fight is not None and effect == "extra_time":
            fight.extra_time_s = (fight.extra_time_s or 0) + rpg_rules.extra_time_s(item)
        elif fight is not None:
            fight.shield = True
        elif redo is not None:
            redo.due_at = now
        await session.commit()
        left = (await rpg_player.inventory(session, user_id)).get(key)
        return PTHelperUseResponse(
            key=key,
            left=left.count if left else 0,
            fight=await self.fight_out(session, content, fight) if fight is not None else None,
            redo=self.trails._redo_out(redo, content, now) if redo is not None else None,
        )

    # ── Player, cosmetics, characters ─────────────────────────────────────────

    async def player_out(self, session: AsyncSession, user_id: int) -> PTPlayerOut:
        now = _utcnow()
        row = await rpg_player.player(session, user_id)
        await rpg_player.sync_unlocks(session, row, now)
        await session.commit()
        unlocks = await rpg_player.unlock_rows(session, user_id)
        counts = rpg_player.helper_counts((await rpg_player.inventory(session, user_id)).values())
        effects = await rpg_player.effects_for(session, user_id, row.character_key, boss=False)
        info = rpg_rules.level_info(row.xp)
        catalog: list[PTCatalogEntry] = []
        for item in rpg_items.ITEMS:
            if not item.approved:
                continue
            unlocked = item.kind == rpg_items.HELPER or rpg_player.is_unlocked(item, unlocks)
            if item.kind == rpg_items.CHARACTER:
                equipped = rpg_player.character(row.character_key).key == item.key
            else:
                equipped = bool(unlocks.get(item.key) and unlocks[item.key].equipped)
            catalog.append(PTCatalogEntry(
                key=item.key, name=item.name, kind=item.kind, description=item.description, sprite=item.sprite,
                slot=item.slot, unlock=item.unlock.describe(), unlocked=unlocked, equipped=equipped,
                count=counts.get(item.key, 0) if item.kind == rpg_items.HELPER else 0,
            ))
        return PTPlayerOut(
            level=info.level,
            xp=info.xp,
            level_start_xp=info.level_start_xp,
            next_level_xp=info.next_level_xp,
            rounds_won=row.rounds_won,
            first_try_wins=row.first_try_wins,
            first_try_rate=rpg_rules.first_try_rate(row.rounds_won, row.first_try_wins),
            character_key=rpg_player.character(row.character_key).key,
            helper_cap=rpg_rules.helper_cap(effects),
            helpers={k: v for k, v in counts.items() if v > 0},
            catalog=catalog,
        )

    async def equip(self, session: AsyncSession, user_id: int, key: str, equipped: bool) -> PTPlayerOut:
        item = rpg_items.get(key)
        if item is None or item.kind != rpg_items.COSMETIC or not item.approved:
            raise ResourceNotFoundException("Cosmetic")
        row = await rpg_player.player(session, user_id)
        await rpg_player.sync_unlocks(session, row, _utcnow())
        unlocks = await rpg_player.unlock_rows(session, user_id)
        mine = unlocks.get(key)
        if mine is None:
            raise TrailConflict(f"Not unlocked yet: {item.unlock.describe()}.")
        if equipped:
            for other_key, other in unlocks.items():
                other_item = rpg_items.get(other_key)
                if other_item is not None and other_item.slot == item.slot and other_key != key:
                    other.equipped = False
        mine.equipped = equipped
        await session.commit()
        return await self.player_out(session, user_id)

    async def select_character(self, session: AsyncSession, user_id: int, key: str) -> PTPlayerOut:
        """Open fights keep the fighter they started with."""
        item = rpg_items.get(key)
        if item is None or item.kind != rpg_items.CHARACTER or not item.approved:
            raise ResourceNotFoundException("Character")
        row = await rpg_player.player(session, user_id)
        await rpg_player.sync_unlocks(session, row, _utcnow())
        if not rpg_player.is_unlocked(item, await rpg_player.unlock_rows(session, user_id)):
            raise TrailConflict(f"Not unlocked yet: {item.unlock.describe()}.")
        row.character_key = item.key
        await session.commit()
        return await self.player_out(session, user_id)
