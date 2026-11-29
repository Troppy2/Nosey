"""Solutions tab lesson notes: a problem maps to the Pattern Trails paths that teach it
(fight pool, step, or the path lecture's worked example), never through a gate item."""
from __future__ import annotations

import json

import pytest

from src.models.lc_sync import LCLecture
from src.models.pattern_trail import PTGateItem, PTPathProblem, PTStep, PTSubtopic, PTTopic
from src.services.pattern_trails.lessons import lessons_for_problem
from tests.test_mcp_connector import client, seeded  # noqa: F401  (fixtures)

pytestmark = pytest.mark.asyncio


async def _seed(maker) -> None:
    async with maker() as session:
        second_topic = PTTopic(slug="sw", title="Sliding Window", sort_order=1)
        topic = PTTopic(slug="arrays", title="Arrays", sort_order=0)
        session.add_all([topic, second_topic])
        await session.flush()
        pool = PTSubtopic(topic_id=topic.id, slug="prefix", title="Prefix Sums", sort_order=0, lecture_slug="prefix-sum",
                          summary="Running totals.", cues_json=json.dumps(["sum of a range"]), template_code="pre = [0]")
        step = PTSubtopic(topic_id=topic.id, slug="kadane", title="Kadane", sort_order=1, lecture_slug="not-recorded")
        worked = PTSubtopic(topic_id=second_topic.id, slug="window", title="Variable Window", sort_order=0,
                            lecture_slug="sliding-window-variable")
        other = PTSubtopic(topic_id=topic.id, slug="other", title="Other", sort_order=2)
        session.add_all([pool, step, worked, other])
        await session.flush()
        session.add_all([
            PTPathProblem(subtopic_id=pool.id, problem_slug="two-sum", difficulty="Easy"),
            PTStep(subtopic_id=step.id, position=1, problem_slug="two-sum", difficulty="Easy"),
            PTGateItem(topic_id=topic.id, problem_slug="gate-only", right_subtopic_id=other.id, cue="c"),
            LCLecture(slug="prefix-sum", category="arrays", title="Prefix Sums", problem_slug="subarray-sum-equals-k", lecture_json="{}"),
            LCLecture(slug="sliding-window-variable", category="sliding-window", title="Window", problem_slug="two-sum", lecture_json="{}"),
        ])
        await session.commit()


async def test_problem_maps_to_pool_step_and_worked_example(db_session_maker) -> None:
    await _seed(db_session_maker)
    async with db_session_maker() as session:
        notes = await lessons_for_problem(session, "two-sum")
    assert [n.path_slug for n in notes] == ["prefix", "kadane", "window"]
    prefix = notes[0]
    assert prefix.topic_title == "Arrays"
    assert prefix.cues == ["sum of a range"]
    assert prefix.template_code == "pre = [0]"
    assert prefix.lecture_slug == "prefix-sum"
    # A lecture that is not recorded yet (and has no related one) plays nothing.
    assert notes[1].lecture_slug is None


async def test_gate_problem_and_unknown_problem_have_no_notes(db_session_maker) -> None:
    await _seed(db_session_maker)
    async with db_session_maker() as session:
        assert await lessons_for_problem(session, "gate-only") == []
        assert await lessons_for_problem(session, "not-a-problem") == []


async def test_route_returns_empty_list_for_a_problem_in_no_path(client) -> None:  # noqa: F811
    res = await client.get("/leetcode/problems/two-sum/lessons")
    assert res.status_code == 200
    assert res.json() == []
