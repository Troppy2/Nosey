"""Pattern Trails RPG fights end to end on SQLite (spec-pattern-trails-rpg.md)."""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import select

from src.database import get_session
from src.dependencies import get_current_user
from src.limiter import limiter
from src.main import app
from src.models.lc_sync import LCCustomProblem, LCProgress
from src.models.pattern_trail import (
    PTGateItem,
    PTInventory,
    PTPathProblem,
    PTPlayer,
    PTRedo,
    PTSubtopic,
    PTTopic,
    PTUserPool,
    PTXPEvent,
)
from src.models.user import User
from src.routes import pattern_trails as pt_routes
from src.schemas.leetcode_schema import LCCustomTestCase, LCGeneratedCustomProblem
from src.schemas.pattern_trails_schema import PTWriteupGrade, PTWriteupPart

pytestmark = pytest.mark.asyncio

TOPIC = "arrays"  # the first character (Pip) unlocks on this boss


@pytest_asyncio.fixture
async def seeded(db_session_maker):
    async with db_session_maker() as session:
        beta = User(email="beta@example.com", google_id="g-beta", is_beta=True, is_admin=False)
        basic = User(email="basic@example.com", google_id="g-basic", is_beta=False, is_admin=False)
        session.add_all([beta, basic])
        topic = PTTopic(slug=TOPIC, title="Arrays", sort_order=0, boss_key="array-ogre")
        session.add(topic)
        await session.flush()
        first = PTSubtopic(topic_id=topic.id, slug="pa", title="Path A", sort_order=0, lecture_slug="pa",
                           cues_json=json.dumps(["cue a"]), enemy_key="loop-snail",
                           round_plan_json=json.dumps(["Easy", "Medium"]))
        second = PTSubtopic(topic_id=topic.id, slug="pb", title="Path B", sort_order=1,
                            round_plan_json=json.dumps(["Easy"]))
        # Two paths that read as one pattern share one gate answer.
        variant = PTSubtopic(topic_id=topic.id, slug="pb-variant", title="Path B variant", sort_order=2,
                             round_plan_json=json.dumps(["Easy"]), gate_pattern="pb")
        session.add_all([first, second, variant])
        await session.flush()
        for sub, rows in (
            (first, [("e1", "Easy"), ("e2", "Easy"), ("m1", "Medium"), ("m2", "Medium")]),
            (second, [("b1", "Easy"), ("b2", "Easy")]),
            (variant, [("v1", "Easy"), ("v2", "Easy")]),
        ):
            for slug, difficulty in rows:
                session.add(PTPathProblem(subtopic_id=sub.id, problem_slug=slug, difficulty=difficulty))
        for index in range(5):
            session.add(PTGateItem(topic_id=topic.id, problem_slug=f"gate-{index}", difficulty="Easy",
                                   right_subtopic_id=(first if index % 2 == 0 else second).id, cue=f"cue {index}"))
        await session.commit()
        return {"beta": beta, "basic": basic}


class _Slot:
    def __init__(self) -> None:
        self.released = 0

    def release(self) -> None:
        self.released += 1


def _generated(title: str = "Bakery shelves") -> LCGeneratedCustomProblem:
    return LCGeneratedCustomProblem(
        title=title, topic="Arrays", difficulty="Medium", description="Count shelves.",
        starter_code="class Solution:\n    def f(self, a):\n        pass",
        test_cases=[LCCustomTestCase(input_text="a = [1]", output_text="1"),
                    LCCustomTestCase(input_text="a = [2]", output_text="2")],
        reference_solution="class Solution:\n    def f(self, a):\n        return a[0]",
    )


@pytest_asyncio.fixture
async def client(db_session_maker, seeded, monkeypatch):
    state = {"user": seeded["beta"]}
    slots: list[_Slot] = []
    calls: dict[str, list] = {"generate": [], "features": []}

    async def _session():
        async with db_session_maker() as session:
            yield session

    async def _user():
        return state["user"]

    async def _gate(session, user, feature):
        calls["features"].append(feature)
        slot = _Slot()
        slots.append(slot)
        return slot

    async def _screen(*args, **kwargs):
        return None

    async def _note(prompt):
        return "note"

    async def _grade(prompt):
        part = PTWriteupPart(ok=True, note="Right.")
        return PTWriteupGrade(approach=part, how_it_works=part, complexity=part, thought_process=part, summary="ok")

    async def _generate(self, **kwargs):
        calls["generate"].append(kwargs)
        return _generated()

    monkeypatch.setattr(pt_routes, "_kojo_gate", _gate)
    monkeypatch.setattr(pt_routes, "screen_user_input", _screen)
    monkeypatch.setattr(pt_routes, "write_reason_note", _note)
    monkeypatch.setattr(pt_routes, "grade_writeup", _grade)
    monkeypatch.setattr(pt_routes.LeetCodeService, "generate_daily_problem", _generate)
    app.dependency_overrides[get_session] = _session
    app.dependency_overrides[get_current_user] = _user
    limiter.reset()
    try:
        async with AsyncClient(app=app, base_url="http://test") as http:
            http.state = state  # type: ignore[attr-defined]
            http.slots = slots  # type: ignore[attr-defined]
            http.calls = calls  # type: ignore[attr-defined]
            yield http
    finally:
        app.dependency_overrides.clear()


async def _start(client, slug: str = "pa", watch: bool = True) -> dict:
    if watch:
        res = await client.post(f"/pattern-trails/subtopics/{slug}/lesson-watched")
        assert res.status_code == 200, res.text
    res = await client.post(f"/pattern-trails/subtopics/{slug}/fight")
    assert res.status_code == 200, res.text
    return res.json()


async def _submit(client, fight_id: int, *, accepted: bool, seconds: int = 60, passed: int = 1, total: int = 4) -> dict:
    res = await client.post(
        f"/pattern-trails/fights/{fight_id}/submit",
        json={"accepted": accepted, "cases_passed": passed, "cases_total": total, "seconds": seconds},
    )
    assert res.status_code == 200, res.text
    return res.json()


async def _win_path(client, slug: str) -> dict:
    fight = await _start(client, slug)
    out = None
    for _ in range(fight["rounds"]):
        out = await _submit(client, fight["id"], accepted=True, total=4, passed=4)
    assert out is not None and out["result"] == "defeated"
    return out


# ── Access and start ──────────────────────────────────────────────────────────


async def test_non_beta_gets_403(client, seeded) -> None:
    client.state["user"] = seeded["basic"]
    assert (await client.get("/pattern-trails/player")).status_code == 403
    assert (await client.post("/pattern-trails/subtopics/pa/fight")).status_code == 403


async def test_fight_needs_the_lesson_and_resumes(client) -> None:
    res = await client.post("/pattern-trails/subtopics/pa/fight")
    assert res.status_code == 409 and "lesson" in res.json()["detail"].lower()
    fight = await _start(client)
    assert fight["round_index"] == 0 and fight["rounds"] == 2
    assert fight["hearts"] == fight["max_hearts"] == 3
    assert fight["enemy"] == {"key": "loop-snail", "name": "Loop Snail", "tier": "Medium"}
    assert fight["fighter"]["key"] == "kojo"
    assert fight["problem"]["slug"] in {"e1", "e2"} and fight["problem"]["difficulty"] == "Easy"
    assert fight["problem"]["time_limit_s"] == 900 and fight["problem"]["source"] == "real"
    again = await _start(client, watch=False)
    assert again["id"] == fight["id"] and again["problem"]["slug"] == fight["problem"]["slug"]


async def test_locked_path_has_no_fight(client) -> None:
    await client.post("/pattern-trails/subtopics/pa/lesson-watched")
    res = await client.post("/pattern-trails/subtopics/pb/fight")
    assert res.status_code == 409


# ── Hearts, retreat, rematch ──────────────────────────────────────────────────


async def test_wrong_submits_cost_hearts_then_kojo_retreats(client, db_session_maker) -> None:
    fight = await _start(client)
    first = fight["problem"]["slug"]
    out = await _submit(client, fight["id"], accepted=False, passed=3, total=4)
    assert (out["result"], out["damage_pct"], out["hearts_lost"], out["fight"]["hearts"]) == ("hit", 75, 1, 2)
    assert out["fight"]["round_best_pct"] == 75
    await _submit(client, fight["id"], accepted=False)
    out = await _submit(client, fight["id"], accepted=False)
    assert out["result"] == "retreat"
    assert out["fight"]["hearts"] == 3 and out["fight"]["round_index"] == 0
    assert out["fight"]["problem"]["slug"] != first and out["fight"]["retreats"] == 1
    assert out["rematch"]["problem_slug"] == first and out["rematch"]["last_result"] == "failed"
    assert out["rewards"]["xp"] == 0


async def test_over_time_still_wins_with_less_xp_and_a_rematch(client) -> None:
    fight = await _start(client)
    out = await _submit(client, fight["id"], accepted=True, seconds=2000)
    assert out["result"] == "round_won" and out["over_time"] is True
    # Easy 10 x 0.5 (over time) x 1.25 (first Submit) = 6
    assert out["rewards"]["xp"] == 6
    assert out["rematch"]["last_result"] == "slow"
    assert out["fight"]["round_index"] == 1 and out["fight"]["problem"]["difficulty"] == "Medium"


async def test_winning_every_round_beats_the_enemy(client, db_session_maker, seeded) -> None:
    fight = await _start(client)
    one = await _submit(client, fight["id"], accepted=True)
    assert one["rewards"]["xp"] == 13  # Easy 10 x 1.25 first try
    two = await _submit(client, fight["id"], accepted=True)
    assert two["result"] == "defeated"
    assert two["rewards"]["xp"] == 25 + 25  # Medium 20 x 1.25 + defeat bonus
    assert two["next_subtopic_opened"] == "pb"
    assert two["fight"]["defeated"] is True and two["fight"]["problem"] is None
    res = await client.post(f"/pattern-trails/fights/{fight['id']}/submit",
                            json={"accepted": True, "cases_passed": 1, "cases_total": 1, "seconds": 5})
    assert res.status_code == 409
    path = (await client.get("/pattern-trails/subtopics/pa")).json()
    assert path["finished"] is True and path["fight"]["defeated"] is True
    mp = (await client.get("/pattern-trails")).json()
    assert mp["player"]["xp"] == 63 and mp["player"]["level"] == 2
    async with db_session_maker() as session:
        done = (await session.execute(select(LCProgress).where(LCProgress.user_id == seeded["beta"].id))).scalars().all()
        assert len(done) == 2 and all(p.done for p in done)


async def test_a_round_never_pays_twice(client, db_session_maker, seeded) -> None:
    await _win_path(client, "pa")
    async with db_session_maker() as session:
        events = (await session.execute(select(PTXPEvent).where(PTXPEvent.user_id == seeded["beta"].id))).scalars().all()
        keys = [(e.source_kind, e.source_id) for e in events]
        assert len(keys) == len(set(keys)) == 3


async def test_refight_pays_xp_but_no_helpers(client, db_session_maker, seeded) -> None:
    async with db_session_maker() as session:
        session.add(PTPlayer(user_id=seeded["beta"].id, xp=0, rounds_won=0, first_try_wins=0,
                             character_key="kojo", rounds_since_drop=2, drop_rotation=0))
        await session.commit()
    await _win_path(client, "pa")  # first round won drops a helper (3rd round since)
    refight = await _start(client, "pa", watch=False)
    assert refight["refight"] is True
    out = await _submit(client, refight["id"], accepted=True)
    assert out["rewards"]["xp"] > 0 and out["rewards"]["helpers"] == {}


# ── Helpers ───────────────────────────────────────────────────────────────────


async def test_helper_drops_every_three_rounds(client) -> None:
    drops = []
    for slug in ("pa", "pb", "pb-variant"):
        out = await _win_path(client, slug)
        drops.append(out["rewards"]["helpers"])
    # Rounds won: 2 (pa) + 1 (pb) = 3 -> the first helper, then 1 more round.
    assert drops[1] == {"extra-time": 1}
    player = (await client.get("/pattern-trails/player")).json()
    assert player["helpers"] == {"extra-time": 1} and player["helper_cap"] == 3


async def _give(db_session_maker, user_id: int, key: str, count: int = 1) -> None:
    async with db_session_maker() as session:
        session.add(PTInventory(user_id=user_id, item_key=key, count=count))
        await session.commit()


async def test_second_chance_blocks_one_wrong_submit(client, db_session_maker, seeded) -> None:
    await _give(db_session_maker, seeded["beta"].id, "second-chance")
    fight = await _start(client)
    res = await client.post("/pattern-trails/helpers/second-chance/use", json={"fight_id": fight["id"]})
    assert res.status_code == 200 and res.json()["left"] == 0 and res.json()["fight"]["shield"] is True
    out = await _submit(client, fight["id"], accepted=False)
    assert out["shield_used"] is True and out["hearts_lost"] == 0 and out["fight"]["hearts"] == 3
    res = await client.post("/pattern-trails/helpers/second-chance/use", json={"fight_id": fight["id"]})
    assert res.status_code == 409


async def test_extra_time_adds_five_minutes(client, db_session_maker, seeded) -> None:
    await _give(db_session_maker, seeded["beta"].id, "extra-time")
    fight = await _start(client)
    res = await client.post("/pattern-trails/helpers/extra-time/use", json={"fight_id": fight["id"]})
    assert res.json()["fight"]["problem"]["time_limit_s"] == 900 + 300


async def test_skip_the_wait_makes_a_rematch_due(client, db_session_maker, seeded) -> None:
    await _give(db_session_maker, seeded["beta"].id, "skip-the-wait")
    fight = await _start(client)
    out = await _submit(client, fight["id"], accepted=True, seconds=5000)
    redo_id = out["rematch"]["id"]
    res = await client.post("/pattern-trails/helpers/skip-the-wait/use", json={"redo_id": redo_id})
    assert res.status_code == 200 and res.json()["redo"]["due"] is True


async def test_helpers_are_off_in_boss_fights(client, db_session_maker, seeded) -> None:
    await _give(db_session_maker, seeded["beta"].id, "extra-time")
    res = await client.post("/pattern-trails/helpers/extra-time/use", json={"gate_attempt_id": 1})
    assert res.status_code == 409 and "boss" in res.json()["detail"].lower()


async def test_no_helpers_left(client) -> None:
    fight = await _start(client)
    res = await client.post("/pattern-trails/helpers/extra-time/use", json={"fight_id": fight["id"]})
    assert res.status_code == 409


# ── Kojo top-up ───────────────────────────────────────────────────────────────


async def test_used_up_pool_waits_on_kojo_then_accepts(client, db_session_maker, seeded) -> None:
    fight = await _start(client)
    # Retreat twice on round 1: both real Easy problems are left behind.
    for _ in range(6):
        out = await _submit(client, fight["id"], accepted=False)
    assert out["fight"]["needs_kojo_problem"] is True and out["fight"]["problem"] is None
    res = await client.post(f"/pattern-trails/fights/{fight['id']}/submit",
                            json={"accepted": True, "cases_passed": 1, "cases_total": 1, "seconds": 5})
    assert res.status_code == 409

    res = await client.post(f"/pattern-trails/fights/{fight['id']}/kojo-problem", json={})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["difficulty"] == "Easy" and body["problem"]["reference_solution"]
    call = client.calls["generate"][-1]
    assert call["with_reference"] is True and call["cues"] == ["cue a"] and call["seed_slug"] in {"e1", "e2"}
    assert client.calls["features"][-1] == "kojo_trail_problem"
    assert all(slot.released == 1 for slot in client.slots)

    res = await client.post(f"/pattern-trails/fights/{fight['id']}/kojo-problem/accept",
                            json={"difficulty": "Easy", "problem": body["problem"], "status": "passed"})
    assert res.status_code == 200, res.text
    problem = res.json()["problem"]
    assert problem["source"] == "kojo" and problem["slug"].startswith("custom-trail-")
    async with db_session_maker() as session:
        saved = (await session.execute(select(LCCustomProblem).where(LCCustomProblem.slug == problem["slug"]))).scalar_one()
        assert saved.user_id == seeded["beta"].id and saved.source == "trail"
        pool = (await session.execute(select(PTUserPool))).scalars().all()
        assert [p.problem_slug for p in pool] == [problem["slug"]]


async def test_kojo_problem_refused_when_round_has_one(client) -> None:
    fight = await _start(client)
    res = await client.post(f"/pattern-trails/fights/{fight['id']}/kojo-problem", json={})
    assert res.status_code == 409
    res = await client.post(f"/pattern-trails/fights/{fight['id']}/kojo-problem", json={"prefetch": True})
    assert res.status_code == 200


async def test_reuse_falls_back_to_a_real_problem(client) -> None:
    fight = await _start(client)
    for _ in range(6):
        out = await _submit(client, fight["id"], accepted=False)
    assert out["fight"]["problem"] is None
    res = await client.post(f"/pattern-trails/fights/{fight['id']}/reuse")
    assert res.status_code == 200 and res.json()["problem"]["slug"] in {"e1", "e2"}


async def test_prefetch_flag_when_few_unseen_remain(client) -> None:
    fight = await _start(client)
    assert fight["prefetch_kojo"] is False  # four unseen ahead
    out = await _submit(client, fight["id"], accepted=True)
    assert out["fight"]["prefetch_kojo"] is True  # two Medium left for the last round


# ── Boss, unlocks, player ─────────────────────────────────────────────────────


async def _beat_boss(client, db_session_maker) -> dict:
    for slug in ("pa", "pb", "pb-variant"):
        await _win_path(client, slug)
    attempt = (await client.post(f"/pattern-trails/gates/{TOPIC}/start")).json()
    assert attempt["boss"]["name"]
    keys = [o["key"] for o in attempt["options"]]
    assert keys.count("pb") == 1 and "pb-variant" not in keys  # shared gate pattern, one answer
    async with db_session_maker() as session:
        right = {i.id: i for i in (await session.execute(select(PTGateItem))).scalars().all()}
    subs = {}
    async with db_session_maker() as session:
        for s in (await session.execute(select(PTSubtopic))).scalars().all():
            subs[s.id] = s.gate_pattern or s.slug
    out = None
    for item in attempt["items"]:
        key = subs[right[item["id"]].right_subtopic_id]
        res = await client.post(f"/pattern-trails/gates/attempts/{attempt['attempt_id']}/pick",
                                json={"item_id": item["id"], "picked_key": key, "reason": "because"})
        assert res.status_code == 200, res.text
        out = res.json()
    assert out is not None and out["attempt"]["passed"] is True
    assert attempt["items"][0]["time_limit_s"] == 900 * 1.25
    return out


async def test_beating_the_boss_pays_helpers_and_unlocks(client, db_session_maker) -> None:
    out = await _beat_boss(client, db_session_maker)
    rewards = out["rewards"]
    assert rewards["xp"] == 50
    assert rewards["helpers"] == {"extra-time": 1, "second-chance": 1, "skip-the-wait": 1}
    assert "yarn-beanie" in rewards["unlocked"]
    player = (await client.get("/pattern-trails/player")).json()
    beanie = next(e for e in player["catalog"] if e["key"] == "yarn-beanie")
    assert beanie["unlocked"] is True
    res = await client.post("/pattern-trails/cosmetics/yarn-beanie/equip", json={"equipped": True})
    assert res.status_code == 200
    assert next(e for e in res.json()["catalog"] if e["key"] == "yarn-beanie")["equipped"] is True


async def test_gate_solve_pays_boss_xp_once(client, db_session_maker) -> None:
    out = await _beat_boss(client, db_session_maker)
    attempt_id = out["attempt"]["attempt_id"]
    item_id = out["attempt"]["items"][0]["id"]
    first = await client.post(f"/pattern-trails/gates/attempts/{attempt_id}/solve",
                              json={"item_id": item_id, "accepted": True, "seconds": 60})
    assert first.json()["rewards"]["xp"] == 20  # Easy 10 x boss 2
    again = await client.post(f"/pattern-trails/gates/attempts/{attempt_id}/solve",
                              json={"item_id": item_id, "accepted": True, "seconds": 60})
    assert again.json()["rewards"] is None


async def test_catalog_hides_unapproved_and_locks_cosmetics(client) -> None:
    player = (await client.get("/pattern-trails/player")).json()
    keys = {e["key"] for e in player["catalog"]}
    assert {"kojo", "extra-time", "red-scarf", "legendary-straw-hat"} <= keys
    assert "night-palette" not in keys  # art not approved yet
    pip = next(e for e in player["catalog"] if e["key"] == "pip")
    assert pip["unlocked"] is False and pip["unlock"] == "Beat the arrays boss"
    assert player["character_key"] == "kojo" and player["level"] == 1
    res = await client.post("/pattern-trails/cosmetics/red-scarf/equip", json={"equipped": True})
    assert res.status_code == 409 and "Level 4" in res.json()["detail"]
    res = await client.post("/pattern-trails/characters/pip/select")
    assert res.status_code == 409 and "arrays boss" in res.json()["detail"]
    assert (await client.post("/pattern-trails/characters/kojo/select")).status_code == 200


async def test_level_four_unlocks_the_scarf(client, db_session_maker, seeded) -> None:
    async with db_session_maker() as session:
        session.add(PTPlayer(user_id=seeded["beta"].id, xp=300, rounds_won=0, first_try_wins=0,
                             character_key="kojo", rounds_since_drop=0, drop_rotation=0))
        await session.commit()
    player = (await client.get("/pattern-trails/player")).json()
    assert player["level"] == 4
    assert next(e for e in player["catalog"] if e["key"] == "red-scarf")["unlocked"] is True


# ── Write-up bonus and rematch XP ─────────────────────────────────────────────

WRITEUP = {
    "code": "class Solution: ...",
    "approach": "Two pointers.",
    "how_it_works": "Move the smaller side.",
    "complexity": "O(n) time.",
    "thought_process": "Sorted input.",
}


async def test_writeup_bonus_pays_once(client) -> None:
    fight = await _start(client)
    res = await client.post(f"/pattern-trails/fights/{fight['id']}/rounds/0/writeup", json=WRITEUP)
    assert res.status_code == 409  # not won yet
    await _submit(client, fight["id"], accepted=True)
    res = await client.post(f"/pattern-trails/fights/{fight['id']}/rounds/0/writeup", json=WRITEUP)
    assert res.status_code == 200 and res.json()["rewards"]["xp"] == 5  # Easy 10 x 50%
    res = await client.post(f"/pattern-trails/fights/{fight['id']}/rounds/0/writeup", json=WRITEUP)
    assert res.status_code == 409


async def test_rematch_pays_a_quarter(client, db_session_maker, seeded) -> None:
    async with db_session_maker() as session:
        session.add(PTRedo(user_id=seeded["beta"].id, problem_slug="two-sum", time_limit_s=900,
                           interval_index=0, due_at=datetime.now(timezone.utc) - timedelta(minutes=1),
                           last_result="failed"))
        await session.commit()
        redo = (await session.execute(select(PTRedo))).scalar_one()
    res = await client.post(f"/pattern-trails/redos/{redo.id}/result", json={"accepted": True, "seconds": 60})
    assert res.status_code == 200 and res.json()["rewards"]["xp"] == 3  # Easy 10 x 25%, half up
