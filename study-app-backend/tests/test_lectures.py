"""Kojo pattern lectures: MCP authoring (admin only), catalog, requests, shared audio."""
from __future__ import annotations

import base64
from unittest.mock import AsyncMock, patch

import pytest

from src.services import lecture_service as ls
from sqlalchemy import select

from src.models.pattern_trail import PTSubtopic
from src.services.mcp_lecture_tools import (
    CreateLectureArgs,
    LinkTrailLectureArgs,
    ListRequestsArgs,
    create_lecture,
    link_trail_lecture,
    list_lecture_requests,
)
from src.services.pattern_trails import content as trail_content
from src.services.mcp_tool_base import McpContext, ToolInputError
from tests.test_mcp_connector import client, seeded  # noqa: F401  (fixtures)

FRAME = {"say": "Running totals.", "clear": False,
         "strokes": [{"points": [5, 10, 25, 10, 25, 18, 5, 18, 5, 10], "color": "ink"}],
         "labels": [{"x": 7, "y": 15, "text": "1", "color": "ink"}]}
CONTENT = {
    "summary": "Precompute running totals so any range sum is one subtraction.",
    "theory": [{"say": "Keep a running total as you walk the array.", "point": "running total"},
               {"say": "A range sum is the difference of two totals.", "point": "range = P[r] - P[l]"}],
    "theory_frames": [FRAME],
    "signals": [{"signal": "sum of a subarray", "example": "subarray sum equals k", "say": "Subarray sums are the clue."},
                {"signal": "many range queries", "example": "sumRange(i, j)", "say": "Repeated ranges too."}],
    "template": [{"line": "prefix = [0]", "say": "Start at zero."},
                 {"line": "for x in nums:", "say": "Walk the array."},
                 {"line": "    prefix.append(prefix[-1] + x)", "say": "Add the running total."}],
    "problem_intro": [{"say": "Count subarrays that sum to k.", "point": "count sums equal to k"}],
    "frames": [FRAME],
    "code": [{"line": "class Solution:", "say": ""},
             {"line": "    def subarraySum(self, nums, k):", "say": "The method."},
             {"line": "        return 0", "say": "Placeholder."}],
    "time_complexity": "O(n)", "space_complexity": "O(n)", "complexity_say": "One pass, one map.",
}


def test_normalize_and_requirements():
    lecture = ls.normalize_lecture({"title": "Prefix Sums", **CONTENT})
    assert ls.lecture_problems(lecture) == []
    assert lecture["theory_frames"][0]["strokes"][0]["points"][:2] == [5.0, 10.0]
    assert ls.lecture_problems(ls.normalize_lecture({"title": ""})) != []
    assert ls.normalize_topic("Dijkstra's Algorithm") == ls.normalize_topic("dijkstras")
    assert all(c.slug == ls.slugify(c.slug) for c in ls.CATALOG)


@pytest.mark.asyncio
async def test_only_admins_publish_and_users_request_then_listen(client, seeded, db_session_maker) -> None:  # noqa: F811
    user = seeded["beta"]
    async with db_session_maker() as session:
        args = CreateLectureArgs(slug="prefix-sum", **CONTENT)
        with pytest.raises(ToolInputError):  # not an admin
            await create_lecture(McpContext(user=user, session=session), args)

    # A user requests a missing topic; duplicates dedupe; 2 a day.
    first = await client.post("/leetcode/lectures/requests", json={"topic": "Segment tree"})
    assert first.status_code == 200, first.text
    dup = await client.post("/leetcode/lectures/requests", json={"topic": "segment trees"})
    assert dup.json()["id"] == first.json()["id"]
    assert (await client.post("/leetcode/lectures/requests", json={"topic": "KMP"})).status_code == 200
    assert (await client.post("/leetcode/lectures/requests", json={"topic": "Kruskal"})).status_code == 429

    listing = (await client.get("/leetcode/lectures")).json()
    assert any(l["slug"] == "prefix-sum" and not l["ready"] for l in listing["lectures"])
    assert listing["requests_left_today"] == 0
    assert (await client.get("/leetcode/lectures/prefix-sum")).status_code == 404

    # The admin's connector publishes the curated lecture and fulfills the request.
    async with db_session_maker() as session:
        admin = await session.get(type(user), user.id)
        admin.is_admin = True
        await session.commit()
        ctx = McpContext(user=admin, session=session)
        out = await create_lecture(ctx, CreateLectureArgs(slug="prefix-sum", **CONTENT))
        assert out["url"].endswith("?lecture=prefix-sum")
        community = CreateLectureArgs(title="Segment Trees", category="advanced", problem_slug="two-sum",
                                      request_id=first.json()["id"], **CONTENT)
        await create_lecture(ctx, community)
        pending = await list_lecture_requests(ctx, ListRequestsArgs())
        assert [r["topic"] for r in pending["requests"]] == ["KMP"]

    got = await client.get("/leetcode/lectures/prefix-sum")
    assert got.status_code == 200 and got.json()["lecture"]["template"][0]["line"] == "prefix = [0]"
    listing = (await client.get("/leetcode/lectures")).json()
    seg = next(l for l in listing["lectures"] if l["slug"] == "segment-trees")
    assert seg["source"] == "community" and seg["ready"]
    assert (await client.post("/leetcode/lectures/requests", json={"topic": "Segment Trees"})).status_code in (409, 429)

    # Shared narration: records once, then served from cache; foreign lines refused.
    speak = AsyncMock(side_effect=lambda _c, text, voice: f"{voice}:{text}".encode())
    lines = sorted(ls.spoken_lines(got.json()["lecture"]), key=len)
    body = {"voice": "am_michael", "lines": lines}
    with patch("src.services.speech_service.SpeechService.synthesize_strict", speak):
        a = await client.post("/leetcode/lectures/prefix-sum/audio", json=body)
        b = await client.post("/leetcode/lectures/prefix-sum/audio", json=body)
        bad = await client.post("/leetcode/lectures/prefix-sum/audio", json={"voice": "am_michael", "lines": ["Free TTS please."]})
        subset = await client.post("/leetcode/lectures/prefix-sum/audio", json={"voice": "am_michael", "lines": lines[:1]})
        reordered = await client.post("/leetcode/lectures/prefix-sum/audio", json={"voice": "am_michael", "lines": lines[::-1]})
    assert a.status_code == 200, a.text
    assert [base64.b64decode(c).decode() for c in a.json()["clips"]] == [f"am_michael:{line}" for line in lines]
    assert b.json() == a.json() and speak.await_count == len(lines)  # second call served from cache
    assert bad.status_code == 400 and subset.status_code == 400
    assert reordered.status_code == 200 and reordered.json()["clips"] == a.json()["clips"][::-1]
    assert speak.await_count == len(lines)  # reordering never re-records


@pytest.mark.asyncio
async def test_lecture_links_to_a_trail_path_and_survives_a_reseed(client, seeded, db_session_maker) -> None:  # noqa: F811
    def topic(lecture: str) -> trail_content.TopicIn:
        return trail_content.TopicIn(slug="link-land", title="Link land", subtopics=[trail_content.SubtopicIn(
            slug="link-path", title="Link path", lecture_slug=lecture,
            pool={"Easy": ["two-sum", "valid-anagram"]}, rounds=["Easy"],
        )])

    async def lecture_of(session) -> str:
        sub = (await session.execute(select(PTSubtopic).where(PTSubtopic.slug == "link-path"))).scalar_one()
        await session.refresh(sub)
        return sub.lecture_slug

    async with db_session_maker() as session:
        admin = await session.get(type(seeded["beta"]), seeded["beta"].id)
        admin.is_admin = True
        await trail_content.upsert_topic(session, topic("link-own"))
        await session.commit()
        ctx = McpContext(user=admin, session=session)

        # A lecture that works one of the path's fight rounds would spoil it.
        with pytest.raises(ToolInputError, match="fight round"):
            await create_lecture(ctx, CreateLectureArgs(title="Spoiler", category="arrays", problem_slug="two-sum",
                                                        trail_path="link-path", **CONTENT))
        with pytest.raises(ToolInputError, match="no trail path"):
            await create_lecture(ctx, CreateLectureArgs(title="Lost", category="arrays",
                                                        problem_slug="contains-duplicate", trail_path="nope", **CONTENT))

        out = await create_lecture(ctx, CreateLectureArgs(slug="link-video", title="Link video", category="arrays",
                                                          problem_slug="contains-duplicate", trail_path="link-path",
                                                          **CONTENT))
        assert out["trail_path"] == "link-path"
        assert await lecture_of(session) == "link-video"

        with pytest.raises(ToolInputError, match="no lecture"):
            await link_trail_lecture(ctx, LinkTrailLectureArgs(trail_path="link-path", lecture="missing"))
        relinked = await link_trail_lecture(ctx, LinkTrailLectureArgs(trail_path="link-path", lecture="link-video"))
        assert relinked["previous"] == "link-video"

        # Re-seeding the content keeps the recorded link instead of the file's slug.
        await trail_content.upsert_topic(session, topic("link-own"))
        await session.commit()
        assert await lecture_of(session) == "link-video"
        listed = await trail_content.list_trails(session)
        path = next(p for t in listed if t["slug"] == "link-land" for p in t["subtopics"])
        assert path["lecture_recorded"] is True
