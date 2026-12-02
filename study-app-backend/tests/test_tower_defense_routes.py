"""Tower Defense routes end to end on SQLite (spec: todo-tower-defense.md, section 0)."""
from __future__ import annotations

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import select

from src.database import get_session
from src.dependencies import get_current_user
from src.main import app
from src.models.flashcard import Flashcard
from src.models.folder import Folder
from src.models.pattern_trail import PTPlayer, PTXPEvent
from src.models.user import User
from src.services.tower_defense import registry as reg

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def seeded(db_session_maker):
    async with db_session_maker() as session:
        beta = User(email="beta@example.com", google_id="g-beta", is_beta=True, is_admin=False)
        basic = User(email="basic@example.com", google_id="g-basic", is_beta=False, is_admin=False)
        other = User(email="other@example.com", google_id="g-other", is_beta=True, is_admin=False)
        session.add_all([beta, basic, other])
        await session.flush()
        mine = Folder(user_id=beta.id, name="Bio")
        theirs = Folder(user_id=other.id, name="Chem")
        session.add_all([mine, theirs])
        await session.flush()
        cards = [Flashcard(folder_id=mine.id, front=f"q{i}", back=f"a{i}") for i in range(6)]
        their_card = Flashcard(folder_id=theirs.id, front="x", back="y")
        session.add_all([*cards, their_card])
        await session.commit()
        return {
            "beta": beta, "basic": basic, "other": other, "folder": mine.id, "their_folder": theirs.id,
            "cards": [c.id for c in cards], "their_card": their_card.id,
        }


@pytest_asyncio.fixture
async def client(db_session_maker, seeded):
    state = {"user": seeded["beta"]}

    async def _session():
        async with db_session_maker() as session:
            yield session

    async def _user():
        return state["user"]

    app.dependency_overrides[get_session] = _session
    app.dependency_overrides[get_current_user] = _user
    try:
        async with AsyncClient(app=app, base_url="http://test") as http:
            http.state = state  # type: ignore[attr-defined]
            yield http
    finally:
        app.dependency_overrides.clear()


def _run(run_id: str = "run-0001", **over) -> dict:
    body = {
        "client_run_id": run_id, "board": "b", "result": "lost", "reviewed": False, "waves_cleared": 4,
        "review_waves": 3, "cards_answered": 10, "right": 8, "best_streak": 5, "clean_streak": 2,
        "score": 900, "duration_ms": 180000, "missed_card_ids": [],
    }
    body.update(over)
    return body


def _grid() -> list[str]:
    rows = ["." * reg.CHAR_COLS for _ in range(reg.CHAR_ROWS)]
    rows[4] = "...kkkkkk....."
    return rows


_PINS = {"head": [5, -3], "neck": [5, 8], "paw": [11, 6]}


async def test_basic_users_are_refused(client, seeded):
    client.state["user"] = seeded["basic"]
    res = await client.get("/tower-defense/profile")
    assert res.status_code == 403


async def test_new_profile(client):
    res = await client.get("/tower-defense/profile")
    assert res.status_code == 200, res.text
    body = res.json()
    assert [b["key"] for b in body["boards"] if b["unlocked"]] == ["b"]
    assert body["boards"][0]["towers_unlocked"] == ["post", "yarn", "jug"]
    assert len(body["cosmetics"]) == 9 and not any(c["unlocked"] for c in body["cosmetics"])
    assert body["xp_today"] == 0 and body["xp_cap"] == 100
    assert body["character_id"] is None and body["characters"] == []


async def test_save_run_pays_xp_once(client, seeded, db_session_maker):
    folder = seeded["folder"]
    missed = seeded["cards"][:2]
    res = await client.post(f"/tower-defense/folders/{folder}/runs", json=_run(missed_card_ids=missed))
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["rewards"]["xp"] == 20 and body["run"]["xp"] == 20
    assert body["run"]["accuracy"] == 0.8
    assert body["run"]["missed_card_ids"] == sorted(missed)
    assert body["new_best"] is True and body["best_wave"] == 4
    again = await client.post(f"/tower-defense/folders/{folder}/runs", json=_run(missed_card_ids=missed))
    assert again.status_code == 201
    assert again.json()["duplicate"] is True and again.json()["rewards"]["xp"] == 0
    async with db_session_maker() as session:
        events = (await session.execute(select(PTXPEvent))).scalars().all()
        player = (await session.execute(select(PTPlayer))).scalar_one()
    assert len(events) == 1 and events[0].source_kind == "td_run" and player.xp == 20


async def test_daily_cap(client, seeded):
    folder = seeded["folder"]
    first = await client.post(f"/tower-defense/folders/{folder}/runs", json=_run("cap-run-1", waves_cleared=15))
    assert first.json()["run"]["xp"] == 100  # 12 * 5 + 3 * 15 = 105, capped to 100
    assert first.json()["xp_today"] == 100
    second = await client.post(f"/tower-defense/folders/{folder}/runs", json=_run("cap-run-2", waves_cleared=3))
    assert second.json()["run"]["xp"] == 0


async def test_unlocks_boards_towers_and_cosmetics(client, seeded):
    folder = seeded["folder"]
    res = await client.post(
        f"/tower-defense/folders/{folder}/runs",
        json=_run("unlock-run", waves_cleared=10, reviewed=True, clean_streak=5, cards_answered=40, right=30),
    )
    body = res.json()
    assert body["new_boards"] == ["a"]
    assert body["new_towers"] == [{"board": "b", "tower": "laser"}]
    assert set(body["new_cosmetics"]) == {"chef-hat", "bandana", "pot-lid"}
    profile = (await client.get("/tower-defense/profile")).json()
    assert [b["key"] for b in profile["boards"] if b["unlocked"]] == ["b", "a"]
    board_a = next(b for b in profile["boards"] if b["key"] == "a")
    assert board_a["towers_unlocked"] == ["post", "yarn", "jug"]  # towers are per board


async def test_locked_board_and_bad_runs(client, seeded):
    folder = seeded["folder"]
    res = await client.post(f"/tower-defense/folders/{folder}/runs", json=_run("locked-c", board="c"))
    assert res.status_code == 400 and "locked" in res.json()["detail"]
    res = await client.post(f"/tower-defense/folders/{folder}/runs", json=_run("bad-right", right=11))
    assert res.status_code == 422
    res = await client.post(
        f"/tower-defense/folders/{folder}/runs", json=_run("not-mine", missed_card_ids=[seeded["their_card"]])
    )
    assert res.status_code == 400
    res = await client.post(f"/tower-defense/folders/{seeded['their_folder']}/runs", json=_run("other-folder"))
    assert res.status_code == 404


async def test_folder_summary(client, seeded):
    folder = seeded["folder"]
    await client.post(f"/tower-defense/folders/{folder}/runs", json=_run("summary-1", waves_cleared=3, score=500))
    await client.post(f"/tower-defense/folders/{folder}/runs", json=_run("summary-2", waves_cleared=6, score=400))
    res = await client.get(f"/tower-defense/folders/{folder}/runs")
    body = res.json()
    assert body["best_wave"] == {"b": 6} and body["best_score"] == 500 and len(body["runs"]) == 2
    assert (await client.get(f"/tower-defense/folders/{seeded['their_folder']}/runs")).status_code == 404


async def test_equip_only_earned_cosmetics(client, seeded):
    res = await client.put("/tower-defense/equipped", json={"head": "chef-hat"})
    assert res.status_code == 400
    await client.post(
        f"/tower-defense/folders/{seeded['folder']}/runs", json=_run("equip-run", reviewed=True)
    )
    res = await client.put("/tower-defense/equipped", json={"head": "chef-hat", "neck": None})
    assert res.status_code == 200 and res.json()["head"] == "chef-hat"
    res = await client.put("/tower-defense/equipped", json={"neck": "chef-hat"})
    assert res.status_code == 400
    profile = (await client.get("/tower-defense/profile")).json()
    assert profile["equipped"]["head"] == "chef-hat"


async def test_characters_crud_cap_and_privacy(client, seeded):
    made = []
    for i in range(3):
        res = await client.post("/tower-defense/characters", json={"name": f"Toast {i}", "pixels": _grid(), "pins": _PINS})
        assert res.status_code == 201, res.text
        made.append(res.json()["id"])
    res = await client.post("/tower-defense/characters", json={"name": "Four", "pixels": _grid(), "pins": _PINS})
    assert res.status_code == 400 and "up to 3" in res.json()["detail"]

    blank = ["." * reg.CHAR_COLS for _ in range(reg.CHAR_ROWS)]
    res = await client.put(f"/tower-defense/characters/{made[0]}", json={"name": "Toast", "pixels": blank, "pins": _PINS})
    assert res.status_code == 400

    res = await client.put("/tower-defense/character", json={"character_id": made[0]})
    assert res.status_code == 200 and res.json()["character_id"] == made[0]

    client.state["user"] = seeded["other"]
    assert (await client.put("/tower-defense/character", json={"character_id": made[0]})).status_code == 404
    assert (await client.delete(f"/tower-defense/characters/{made[0]}")).status_code == 404
    assert (await client.get("/tower-defense/profile")).json()["characters"] == []

    client.state["user"] = seeded["beta"]
    assert (await client.delete(f"/tower-defense/characters/{made[0]}")).status_code == 204
    profile = (await client.get("/tower-defense/profile")).json()
    assert profile["character_id"] is None
    assert [c["id"] for c in profile["characters"]] == made[1:]
