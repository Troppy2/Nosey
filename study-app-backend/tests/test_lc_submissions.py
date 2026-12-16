"""KojoCode submissions saved on the server: the Submissions tab shows any Submit's
result, code and Kojo's feedback on every device (spec-kojocode-submit-flow Part B)."""
from __future__ import annotations

import pytest
from sqlalchemy import select

from src.models.lc_sync import LCStruggleEvent, LCSubmission, LCTestRun
from src.schemas.leetcode_schema import LeetCodeGradeResponse
from src.services.leetcode_service import LeetCodeService
from tests.test_mcp_connector import client, seeded  # noqa: F401  (fixtures)

RESULT = {"ok": False, "output": "1 of 2 cases failed", "cases": [{"label": "Official 1", "passed": False, "actual": "1", "expected": "2"}]}
SUBMIT = {
    "problem_slug": "two-sum",
    "topic": "arrays",
    "subtopic": "Hash Map",
    "difficulty": "Easy",
    "passed": False,
    "verdict": "Wrong answer",
    "cases_passed": 1,
    "cases_total": 2,
    "runtime_ms": 12,
    "elapsed_ms": 60000,
    "result": RESULT,
    "code": "class Solution:\n    pass",
}
GRADE = {"title_slug": "two-sum", "title": "Two Sum", "user_code": "x", "test_results": "[]", "topic": "arrays"}


async def _all(db_session_maker, model):
    async with db_session_maker() as session:
        return list((await session.execute(select(model))).scalars().all())


@pytest.mark.asyncio
async def test_submit_saves_the_row_and_the_scorer_run(client, db_session_maker) -> None:  # noqa: F811
    created = await client.post("/leetcode/submissions", json=SUBMIT)
    assert created.status_code == 200
    sub_id = created.json()["id"]

    runs = await _all(db_session_maker, LCTestRun)
    assert [(r.problem_slug, r.passed, r.subtopic) for r in runs] == [("two-sum", False, "Hash Map")]
    # Normal mode: /grade logs the failure, so the submit adds no struggle event.
    assert await _all(db_session_maker, LCStruggleEvent) == []

    listed = (await client.get("/leetcode/submissions/two-sum")).json()
    assert [(r["id"], r["verdict"], r["test_run_id"], r["has_feedback"]) for r in listed] == [
        (sub_id, "Wrong answer", runs[0].id, False)
    ]
    assert "code" not in listed[0]

    detail = (await client.get(f"/leetcode/submissions/two-sum/{sub_id}")).json()
    assert detail["result"] == RESULT
    assert detail["code"] == SUBMIT["code"]
    assert detail["feedback"] is None


@pytest.mark.asyncio
async def test_realism_failed_submit_logs_struggle_signal(client, db_session_maker) -> None:  # noqa: F811
    assert (await client.post("/leetcode/submissions", json={**SUBMIT, "grade_skipped": True})).status_code == 200
    events = await _all(db_session_maker, LCStruggleEvent)
    assert [(e.event_type, e.problem_slug) for e in events] == [("failed_grade", "two-sum")]


@pytest.mark.asyncio
async def test_keeps_newest_ten_per_problem(client, db_session_maker) -> None:  # noqa: F811
    ids = [(await client.post("/leetcode/submissions", json={**SUBMIT, "elapsed_ms": i})).json()["id"] for i in range(11)]
    await client.post("/leetcode/submissions", json={**SUBMIT, "problem_slug": "three-sum"})
    listed = (await client.get("/leetcode/submissions/two-sum")).json()
    assert len(listed) == 10
    assert ids[0] not in {row["id"] for row in listed}
    # The scorer keeps every run: pruning a submission never touches lc_test_runs.
    assert len(await _all(db_session_maker, LCTestRun)) == 12
    assert len((await client.get("/leetcode/submissions/three-sum")).json()) == 1


@pytest.mark.asyncio
async def test_other_users_cannot_read_a_submission(client, seeded) -> None:  # noqa: F811
    sub_id = (await client.post("/leetcode/submissions", json=SUBMIT)).json()["id"]
    client.state["user"] = seeded["other"]
    assert (await client.get("/leetcode/submissions/two-sum")).json() == []
    assert (await client.get(f"/leetcode/submissions/two-sum/{sub_id}")).status_code == 404


@pytest.mark.asyncio
async def test_oversized_result_is_refused(client) -> None:  # noqa: F811
    huge = {**RESULT, "output": "x" * 70_000}
    assert (await client.post("/leetcode/submissions", json={**SUBMIT, "result": huge})).status_code == 400


@pytest.mark.asyncio
async def test_grade_writes_feedback_onto_own_submission_only(client, seeded, monkeypatch) -> None:  # noqa: F811
    async def fake_grade(self, **kwargs):
        return LeetCodeGradeResponse(feedback="Use a hash map.")

    monkeypatch.setattr(LeetCodeService, "grade", fake_grade)
    sub_id = (await client.post("/leetcode/submissions", json=SUBMIT)).json()["id"]

    # Another user's grade with this id is ignored, never a 4xx.
    client.state["user"] = seeded["other"]
    foreign = await client.post("/leetcode/grade", json={**GRADE, "submission_id": sub_id})
    assert foreign.status_code == 200
    client.state["user"] = seeded["beta"]
    assert (await client.get(f"/leetcode/submissions/two-sum/{sub_id}")).json()["feedback"] is None

    graded = await client.post("/leetcode/grade", json={**GRADE, "submission_id": sub_id})
    assert graded.status_code == 200 and graded.json()["feedback"] == "Use a hash map."
    detail = (await client.get(f"/leetcode/submissions/two-sum/{sub_id}")).json()
    assert detail["feedback"] == "Use a hash map." and detail["has_feedback"] is True

    # A grade without an id still works (the create failed, or an older client).
    assert (await client.post("/leetcode/grade", json=GRADE)).status_code == 200
