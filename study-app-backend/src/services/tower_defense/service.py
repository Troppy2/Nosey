"""Tower Defense DB service. Stateless; instantiated per request. Pure numbers and
checks live in rules.py, the catalog in registry.py.

The browser runs the game. The server trusts its counts only as far as they matter:
they move personal bests and milestone counters, and XP is paid from the waves
cleared, capped per local day and paid once per client run id.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.flashcard import Flashcard
from src.models.folder import Folder
from src.models.tower_defense import TDBoardProgress, TDCharacter, TDPlayer, TDRun, TDUnlock
from src.schemas.pattern_trails_schema import PTRewardsOut
from src.schemas.tower_defense_schema import (
    TDBoardOut,
    TDCharacterIn,
    TDCharacterOut,
    TDCosmeticOut,
    TDEffectOut,
    TDEquipped,
    TDFolderSummary,
    TDLevelOut,
    TDPins,
    TDProfileOut,
    TDRunCreate,
    TDRunOut,
    TDRunSaved,
    TDStatsOut,
    TDTowerOut,
    TDTowerUnlockOut,
)
from src.services.pattern_trails import rpg_player, rpg_rules
from src.services.solve_ledger import local_day
from src.services.tower_defense import registry as reg
from src.services.tower_defense import rules
from src.utils.exceptions import ResourceNotFoundException, ValidationException


def _now() -> datetime:
    return datetime.now(timezone.utc)


class TowerDefenseService:
    # ── Lookups ───────────────────────────────────────────────────────────────

    async def _own_folder(self, session: AsyncSession, user_id: int, folder_id: int) -> Folder:
        folder = (
            await session.execute(select(Folder).where(Folder.id == folder_id, Folder.user_id == user_id))
        ).scalar_one_or_none()
        if folder is None:
            raise ResourceNotFoundException("Folder")
        return folder

    async def _player(self, session: AsyncSession, user_id: int) -> TDPlayer:
        row = (await session.execute(select(TDPlayer).where(TDPlayer.user_id == user_id))).scalar_one_or_none()
        if row is None:
            row = TDPlayer(user_id=user_id, total_right=0, bosses_beaten=0, best_streak=0, best_clean_streak=0,
                           decks_reviewed=0)
            session.add(row)
            await session.flush()
        return row

    async def _best_waves(self, session: AsyncSession, user_id: int) -> dict[str, TDBoardProgress]:
        rows = (
            await session.execute(select(TDBoardProgress).where(TDBoardProgress.user_id == user_id))
        ).scalars().all()
        return {r.board: r for r in rows}

    async def _unlocked(self, session: AsyncSession, user_id: int) -> set[str]:
        rows = (await session.execute(select(TDUnlock.item_key).where(TDUnlock.user_id == user_id))).scalars().all()
        return set(rows)

    async def _characters(self, session: AsyncSession, user_id: int) -> list[TDCharacter]:
        return list(
            (
                await session.execute(
                    select(TDCharacter).where(TDCharacter.user_id == user_id).order_by(TDCharacter.id)
                )
            ).scalars().all()
        )

    async def _xp_today(self, session: AsyncSession, user_id: int, day: str) -> int:
        total = (
            await session.execute(
                select(func.coalesce(func.sum(TDRun.xp), 0)).where(TDRun.user_id == user_id, TDRun.day == day)
            )
        ).scalar_one()
        return int(total or 0)

    @staticmethod
    def _counters(p: TDPlayer) -> dict[str, int]:
        return {
            reg.STAT_DECKS_REVIEWED: p.decks_reviewed,
            reg.STAT_BEST_STREAK: p.best_streak,
            reg.STAT_TOTAL_RIGHT: p.total_right,
            reg.STAT_BOSSES: p.bosses_beaten,
            reg.STAT_CLEAN_STREAK: p.best_clean_streak,
        }

    async def _sync_cosmetics(
        self, session: AsyncSession, p: TDPlayer, best: dict[str, int], have: set[str]
    ) -> list[str]:
        """Write a sticky row for every cosmetic whose milestone is now met."""
        earned = rules.cosmetics_earned(rules.stat_values(self._counters(p), best))
        fresh = rules.new_keys(have, earned)
        now = _now()
        for key in fresh:
            session.add(TDUnlock(user_id=p.user_id, item_key=key, unlocked_at=now))
        return fresh

    # ── Output builders ───────────────────────────────────────────────────────

    @staticmethod
    def _character_out(c: TDCharacter) -> TDCharacterOut:
        return TDCharacterOut(id=c.id, name=c.name, pixels=c.pixels.split("\n"),
                              pins=TDPins(**json.loads(c.pins_json)), updated_at=c.updated_at)

    @staticmethod
    def _run_out(r: TDRun) -> TDRunOut:
        return TDRunOut(
            id=r.id, board=r.board, result=r.result, reviewed=r.reviewed, waves_cleared=r.waves_cleared,
            cards_answered=r.cards_answered, right=r.right, accuracy=r.accuracy, best_streak=r.best_streak,
            score=r.score, duration_ms=r.duration_ms, missed_card_ids=json.loads(r.missed_card_ids_json or "[]"),
            xp=r.xp, created_at=r.created_at,
        )

    # ── Profile ───────────────────────────────────────────────────────────────

    async def profile(self, session: AsyncSession, user_id: int, tz_offset: int) -> TDProfileOut:
        p = await self._player(session, user_id)
        pt = await rpg_player.player(session, user_id)
        progress = await self._best_waves(session, user_id)
        best = {k: r.best_wave for k, r in progress.items()}
        # Catch up on any milestone the registry gained since the last run.
        have = await self._unlocked(session, user_id)
        have.update(await self._sync_cosmetics(session, p, best, have))
        stats = rules.stat_values(self._counters(p), best)
        open_boards = set(rules.boards_unlocked(best))
        chars = await self._characters(session, user_id)
        out = TDProfileOut(
            level=TDLevelOut(**rpg_rules.level_info(pt.xp).__dict__),
            xp_today=await self._xp_today(session, user_id, local_day(tz_offset)),
            xp_cap=reg.XP_DAILY_CAP,
            stats=TDStatsOut(
                total_right=p.total_right, bosses_beaten=p.bosses_beaten, best_streak=p.best_streak,
                best_clean_streak=p.best_clean_streak, decks_reviewed=p.decks_reviewed,
                best_wave=stats[reg.STAT_BEST_WAVE],
            ),
            boards=[
                TDBoardOut(key=b.key, name=b.name, unlock_wave=b.unlock_wave, unlocked=b.key in open_boards,
                           best_wave=best.get(b.key, 0), towers_unlocked=rules.towers_unlocked(best.get(b.key, 0)))
                for b in reg.BOARDS
            ],
            towers=[TDTowerOut(key=t.key, name=t.name, unlock_wave=t.unlock_wave) for t in reg.TOWERS],
            cosmetics=[
                TDCosmeticOut(
                    key=c.key, name=c.name, slot=c.slot, sprite=c.sprite, description=c.description,
                    effect=TDEffectOut(type=c.effect.type, value=c.effect.value, towers=list(c.effect.towers)),
                    goal=c.milestone.goal, progress=min(stats[c.milestone.stat], c.milestone.n),
                    need=c.milestone.n, unlocked=c.key in have,
                )
                for c in reg.COSMETICS
            ],
            equipped=TDEquipped(head=p.equip_head, neck=p.equip_neck, paw=p.equip_paw),
            characters=[self._character_out(c) for c in chars],
            character_id=p.character_id,
            max_characters=reg.MAX_CHARACTERS,
        )
        await session.commit()
        return out

    # ── Runs ──────────────────────────────────────────────────────────────────

    async def _saved_duplicate(self, session: AsyncSession, user_id: int, existing: TDRun, tz_offset: int) -> TDRunSaved:
        pt = await rpg_player.player(session, user_id)
        level = rpg_rules.level_for(pt.xp)
        progress = await self._best_waves(session, user_id)
        return TDRunSaved(
            run=self._run_out(existing), duplicate=True,
            rewards=PTRewardsOut(level_before=level, level_after=level),
            xp_today=await self._xp_today(session, user_id, local_day(tz_offset)), xp_cap=reg.XP_DAILY_CAP,
            new_best=False, best_wave=progress[existing.board].best_wave if existing.board in progress else 0,
        )

    async def _existing_run(self, session: AsyncSession, user_id: int, client_run_id: str) -> Optional[TDRun]:
        return (
            await session.execute(
                select(TDRun).where(TDRun.user_id == user_id, TDRun.client_run_id == client_run_id)
            )
        ).scalar_one_or_none()

    async def save_run(
        self, session: AsyncSession, user_id: int, folder_id: int, body: TDRunCreate, tz_offset: int
    ) -> TDRunSaved:
        await self._own_folder(session, user_id, folder_id)
        existing = await self._existing_run(session, user_id, body.client_run_id)
        if existing is not None:
            return await self._saved_duplicate(session, user_id, existing, tz_offset)

        if body.board not in reg.BOARD_BY_KEY:
            raise ValidationException("Unknown board.")
        progress = await self._best_waves(session, user_id)
        best_before = {k: r.best_wave for k, r in progress.items()}
        boards_before = rules.boards_unlocked(best_before)
        if body.board not in boards_before:
            raise ValidationException("That board is still locked.")

        missed = sorted(set(body.missed_card_ids))
        if missed:
            found = (
                await session.execute(
                    select(Flashcard.id).where(Flashcard.folder_id == folder_id, Flashcard.id.in_(missed))
                )
            ).scalars().all()
            if len(found) != len(missed):
                raise ValidationException("Some missed cards are not in this folder.")

        p = await self._player(session, user_id)
        have = await self._unlocked(session, user_id)
        towers_before = rules.towers_unlocked(best_before.get(body.board, 0))

        # Counters and bests.
        p.total_right += body.right
        p.bosses_beaten += rules.boss_waves(body.waves_cleared)
        p.best_streak = max(p.best_streak, body.best_streak)
        p.best_clean_streak = max(p.best_clean_streak, body.clean_streak)
        if body.reviewed:
            p.decks_reviewed += 1
        board_row = progress.get(body.board)
        if board_row is None:
            board_row = TDBoardProgress(user_id=user_id, board=body.board, best_wave=0)
            session.add(board_row)
            progress[body.board] = board_row
        new_best = body.waves_cleared > board_row.best_wave
        board_row.best_wave = max(board_row.best_wave, body.waves_cleared)
        best_after = {k: r.best_wave for k, r in progress.items()}

        # XP: earned by waves, capped per local day, paid once per run id.
        day = local_day(tz_offset)
        paid_today = await self._xp_today(session, user_id, day)
        xp = rules.capped_xp(rules.run_xp(body.waves_cleared), paid_today)
        run = TDRun(
            user_id=user_id, folder_id=folder_id, client_run_id=body.client_run_id, board=body.board,
            result=body.result, reviewed=body.reviewed, waves_cleared=body.waves_cleared,
            review_waves=body.review_waves, cards_answered=body.cards_answered, right=body.right,
            best_streak=body.best_streak, clean_streak=body.clean_streak,
            accuracy=round(body.right / body.cards_answered, 4) if body.cards_answered else 0.0,
            score=body.score, duration_ms=body.duration_ms, missed_card_ids_json=json.dumps(missed),
            character_id=p.character_id,
            cosmetics_json=json.dumps([k for k in (p.equip_head, p.equip_neck, p.equip_paw) if k]),
            day=day, xp=xp,
        )
        session.add(run)
        try:
            await session.flush()
        except IntegrityError:
            # The same run id raced in from a second request; that one wins.
            await session.rollback()
            existing = await self._existing_run(session, user_id, body.client_run_id)
            if existing is None:
                raise
            return await self._saved_duplicate(session, user_id, existing, tz_offset)

        pt = await rpg_player.player(session, user_id)
        rewards = rpg_player.start_rewards(pt)
        await rpg_player.award_xp(
            session, pt, rewards, kind=reg.XP_SOURCE_KIND, source_id=body.client_run_id, xp=xp
        )
        await rpg_player.sync_unlocks(session, pt, _now(), rewards)
        new_cosmetics = await self._sync_cosmetics(session, p, best_after, have)

        new_boards = rules.new_keys(boards_before, rules.boards_unlocked(best_after))
        new_towers = [
            TDTowerUnlockOut(board=body.board, tower=t)
            for t in rules.new_keys(towers_before, rules.towers_unlocked(best_after[body.board]))
        ]
        await session.commit()
        await session.refresh(run)
        return TDRunSaved(
            run=self._run_out(run),
            rewards=PTRewardsOut(
                xp=rewards.xp, level_before=rewards.level_before, level_after=rewards.level_after,
                leveled_up=rewards.leveled_up, helpers=rewards.helpers, unlocked=rewards.unlocked,
            ),
            xp_today=paid_today + xp, xp_cap=reg.XP_DAILY_CAP, new_best=new_best,
            best_wave=board_row.best_wave, new_boards=new_boards, new_towers=new_towers,
            new_cosmetics=new_cosmetics,
        )

    async def folder_summary(self, session: AsyncSession, user_id: int, folder_id: int, limit: int) -> TDFolderSummary:
        await self._own_folder(session, user_id, folder_id)
        best_rows = (
            await session.execute(
                select(TDRun.board, func.max(TDRun.waves_cleared), func.max(TDRun.score))
                .where(TDRun.user_id == user_id, TDRun.folder_id == folder_id)
                .group_by(TDRun.board)
            )
        ).all()
        runs = (
            await session.execute(
                select(TDRun)
                .where(TDRun.user_id == user_id, TDRun.folder_id == folder_id)
                .order_by(TDRun.created_at.desc(), TDRun.id.desc())
                .limit(limit)
            )
        ).scalars().all()
        return TDFolderSummary(
            best_wave={board: int(wave or 0) for board, wave, _ in best_rows},
            best_score=max((int(score or 0) for _, _, score in best_rows), default=0),
            runs=[self._run_out(r) for r in runs],
        )

    # ── Wardrobe ──────────────────────────────────────────────────────────────

    async def set_equipped(self, session: AsyncSession, user_id: int, body: TDEquipped) -> TDEquipped:
        p = await self._player(session, user_id)
        try:
            clean = rules.check_equipment(body.model_dump(), await self._unlocked(session, user_id))
        except ValueError as exc:
            raise ValidationException(str(exc)) from exc
        p.equip_head, p.equip_neck, p.equip_paw = clean["head"], clean["neck"], clean["paw"]
        await session.commit()
        return TDEquipped(**clean)

    async def select_character(self, session: AsyncSession, user_id: int, character_id: Optional[int]) -> Optional[int]:
        p = await self._player(session, user_id)
        if character_id is not None:
            await self._own_character(session, user_id, character_id)
        p.character_id = character_id
        await session.commit()
        return character_id

    # ── Drawn characters ──────────────────────────────────────────────────────

    async def _own_character(self, session: AsyncSession, user_id: int, character_id: int) -> TDCharacter:
        row = (
            await session.execute(
                select(TDCharacter).where(TDCharacter.id == character_id, TDCharacter.user_id == user_id)
            )
        ).scalar_one_or_none()
        if row is None:
            raise ResourceNotFoundException("Character")
        return row

    @staticmethod
    def _clean_character(body: TDCharacterIn) -> tuple[str, str, str]:
        try:
            name = rules.check_name(body.name)
            pixels = rules.check_pixels(body.pixels)
            pins = rules.check_pins(body.pins.model_dump())
        except ValueError as exc:
            raise ValidationException(str(exc)) from exc
        return name, pixels, json.dumps(pins)

    async def create_character(self, session: AsyncSession, user_id: int, body: TDCharacterIn) -> TDCharacterOut:
        name, pixels, pins = self._clean_character(body)
        if len(await self._characters(session, user_id)) >= reg.MAX_CHARACTERS:
            raise ValidationException(f"You can keep up to {reg.MAX_CHARACTERS} characters. Delete one first.")
        row = TDCharacter(user_id=user_id, name=name, pixels=pixels, pins_json=pins)
        session.add(row)
        await session.commit()
        await session.refresh(row)
        return self._character_out(row)

    async def update_character(
        self, session: AsyncSession, user_id: int, character_id: int, body: TDCharacterIn
    ) -> TDCharacterOut:
        row = await self._own_character(session, user_id, character_id)
        row.name, row.pixels, row.pins_json = self._clean_character(body)
        await session.commit()
        await session.refresh(row)
        return self._character_out(row)

    async def delete_character(self, session: AsyncSession, user_id: int, character_id: int) -> None:
        row = await self._own_character(session, user_id, character_id)
        p = await self._player(session, user_id)
        if p.character_id == character_id:
            p.character_id = None  # back to Kojo (SQLite does not enforce ON DELETE SET NULL)
        await session.flush()
        await session.delete(row)
        await session.commit()
