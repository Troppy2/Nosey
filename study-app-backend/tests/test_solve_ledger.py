"""The solve ledger (services/solve_ledger.py): what counts toward the KojoCode daily
tally, each once per local day (user, 2026-11-28)."""
from datetime import datetime, timezone

import pytest
from sqlalchemy import select

from src.models.lc_sync import LCActivityDate, LCSolveEvent
from src.models.system_design import SDConceptProgress
from src.services import solve_ledger
from src.services.system_design_service import SystemDesignService
from tests.test_mcp_connector import client, seeded  # noqa: F401  (fixtures)


async def _tally(db, user_id: int, day: str) -> int:
    return await solve_ledger.day_count(db, user_id, day)


def test_local_day_follows_the_client_offset():
    now = datetime(2026, 11, 29, 3, 30, tzinfo=timezone.utc)
    assert solve_ledger.local_day(360, now) == "2026-11-28"  # Chicago, UTC-6
    assert solve_ledger.local_day(-600, now) == "2026-11-29"  # UTC+10
    assert solve_ledger.local_day(99999, now) == solve_ledger.local_day(14 * 60, now)  # clamped


@pytest.mark.asyncio
async def test_a_problem_counts_once_per_day_wherever_it_is_passed(seeded, db_session_maker):  # noqa: F811
    uid = seeded["beta"].id
    async with db_session_maker() as db:
        # Editor pass, the fight's round win, and a bank re-solve of the same problem.
        assert await solve_ledger.record_solve(db, uid, "problem", "two-sum", "2026-11-28")
        assert not await solve_ledger.record_solve(db, uid, "problem", "two-sum", "2026-11-28")
        assert not await solve_ledger.record_solve(db, uid, "problem", "two-sum", "2026-11-28")
        assert await solve_ledger.record_solve(db, uid, "problem", "valid-anagram", "2026-11-28")
        assert await solve_ledger.record_solve(db, uid, "mock", "7", "2026-11-28")
        assert await solve_ledger.record_solve(db, uid, "sd_topic", "caching", "2026-11-28")
        # The same problem on another day counts again.
        assert await solve_ledger.record_solve(db, uid, "problem", "two-sum", "2026-11-29")
        await db.commit()
        assert await _tally(db, uid, "2026-11-28") == 4
        assert await _tally(db, uid, "2026-11-29") == 1
        with pytest.raises(ValueError):
            await solve_ledger.record_solve(db, uid, "visit", "x", "2026-11-28")


@pytest.mark.asyncio
async def test_solves_route_counts_and_progress_sync_no_longer_inflates(client, seeded, db_session_maker):  # noqa: F811
    first = await client.post("/leetcode/solves", json={"problem_slug": "two-sum", "tz_offset_minutes": 0})
    assert first.status_code == 200, first.text
    again = await client.post("/leetcode/solves", json={"problem_slug": "two-sum", "tz_offset_minutes": 0})
    day = first.json()["day"]
    assert first.json()["counted"] and first.json()["today_count"] == 1
    assert not again.json()["counted"] and again.json()["today_count"] == 1
    assert (await client.post("/leetcode/solves", json={"problem_slug": "Bad Slug!"})).status_code == 422

    # A client pushing its own (inflated) tally no longer changes the server's.
    sync = await client.put("/leetcode/progress", json={
        "progress": {"two-sum": True}, "activity_dates": [day], "activity_counts": {day: 9},
    })
    assert sync.status_code == 204
    progress = (await client.get("/leetcode/progress")).json()
    assert progress["activity_counts"][day] == 1


@pytest.mark.asyncio
async def test_first_sync_still_imports_a_guests_history(client, seeded):  # noqa: F811
    sync = await client.put("/leetcode/progress", json={
        "progress": {}, "activity_dates": ["2026-11-01", "2026-11-02"], "activity_counts": {"2026-11-01": 3},
    })
    assert sync.status_code == 204
    counts = (await client.get("/leetcode/progress")).json()["activity_counts"]
    assert counts == {"2026-11-01": 3, "2026-11-02": 1}


@pytest.mark.asyncio
async def test_finishing_a_system_design_topic_counts_once(seeded, db_session_maker):  # noqa: F811
    uid = seeded["beta"].id
    async with db_session_maker() as db:
        row = SDConceptProgress(
            user_id=uid, concept_id="caching", notes_done=True, video_done=True,
            visualizer_done=True, project_done=True, design_done=True, quiz_done=False,
        )
        db.add(row)
        await db.flush()
        await SystemDesignService.count_if_completed(db, uid, row, 0)  # not finished yet
        row.quiz_done = True
        await SystemDesignService.count_if_completed(db, uid, row, 0)  # finished now
        await SystemDesignService.count_if_completed(db, uid, row, 0)  # already finished
        await db.commit()
        events = (await db.execute(select(LCSolveEvent).where(LCSolveEvent.user_id == uid))).scalars().all()
        assert [(e.kind, e.ref) for e in events] == [("sd_topic", "caching")]
        tally = (await db.execute(select(LCActivityDate.count).where(LCActivityDate.user_id == uid))).scalar_one()
        assert tally == 1
