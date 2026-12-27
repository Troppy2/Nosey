"""Kojo pattern lectures: MCP authoring (admin only), catalog, requests, shared audio."""
from __future__ import annotations

import base64
from unittest.mock import AsyncMock, patch

import pytest

from src.services import lecture_service as ls
from sqlalchemy import select

from src.dependencies import get_admin_user
from src.main import app
from src.models.lc_sync import LCLectureRequest
from src.models.pattern_trail import PTSubtopic
from src.models.user import User
from src.services import lc_catalog
from src.services.lecture_practice import HAND_PICKED
from src.services.lecture_requests import lecture_keys
from src.services.mcp_lecture_tools import (
    AnswerRequestArgs,
    CreateLectureArgs,
    LinkTrailLectureArgs,
    ListRequestsArgs,
    RejectRequestArgs,
    answer_lecture_request,
    create_lecture,
    link_trail_lecture,
    list_lecture_requests,
    reject_lecture_request,
)
from src.services.pattern_trails import content as trail_content
from src.services.pattern_trails.trails import ALL_TOPICS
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


def test_lecture_keys_are_strict():
    keys = lecture_keys("union-find", "Union Find (Disjoint Set)")
    assert ls.normalize_topic("the union find algorithm") in keys
    assert ls.normalize_topic("recursion") not in lecture_keys("tree-dfs", "Tree DFS (Recursion)")
    assert ls.normalize_topic("sweep") not in lecture_keys("sweep-line", "Sweep Line")


def test_hand_picked_practice_is_real_and_never_spoils_a_gate():
    gates = {item["slug"] for topic in ALL_TOPICS for item in topic["gate"]}
    for lecture, slugs in HAND_PICKED.items():
        worked = ls.CATALOG_BY_SLUG[lecture].problem_slug
        assert len(slugs) >= 4 and len(slugs) == len(set(slugs)), lecture
        for slug in slugs:
            assert lc_catalog.get(slug), f"{lecture}: {slug} is not a built-in problem"
            assert slug not in gates and slug != worked, f"{lecture}: {slug}"


async def _ask(session, user_id: int, topic: str) -> int:
    row = LCLectureRequest(user_id=user_id, topic=topic, normalized=ls.normalize_topic(topic), status="pending")
    session.add(row)
    await session.commit()
    return row.id


@pytest.mark.asyncio
async def test_every_asker_hears_back_when_the_lecture_arrives(client, seeded, db_session_maker) -> None:  # noqa: F811
    me = seeded["beta"].id
    async with db_session_maker() as session:
        await _ask(session, seeded["other"].id, "Sweep Line")

    # Someone else already asked: I still get my own row, so I hear back too.
    mine = (await client.post("/leetcode/lectures/requests", json={"topic": "sweep line algorithm"})).json()
    assert mine["status"] == "pending" and mine["created_at"].endswith("Z")

    async with db_session_maker() as session:
        admin = await session.get(User, me)
        admin.is_admin = True
        await session.commit()
        out = await create_lecture(McpContext(user=admin, session=session), CreateLectureArgs(slug="sweep-line", **CONTENT))
        assert out["requests_answered"] == 2  # no request_id needed: the topic matches
        rows = (await session.execute(select(LCLectureRequest))).scalars().all()
        assert {(r.status, r.lecture_slug) for r in rows} == {("done", "sweep-line")}

    row = (await client.get("/leetcode/lectures")).json()["requests"][0]
    assert row["unseen"] is True and row["lecture_title"] == "Sweep Line"
    assert (await client.post("/leetcode/lectures/requests/seen", json={"lecture_slug": "sweep-line"})).status_code == 204
    assert (await client.get("/leetcode/lectures")).json()["requests"][0]["unseen"] is False

    # The exact topic exists now, but the lecture may not have answered the question.
    again = await client.post("/leetcode/lectures/requests", json={"topic": "Sweep line"})
    assert again.status_code == 409 and "Sweep Line" in again.json()["detail"]
    anyway = await client.post("/leetcode/lectures/requests", json={"topic": "Sweep line", "anyway": True})
    assert anyway.status_code == 200 and anyway.json()["status"] == "pending"


@pytest.mark.asyncio
async def test_admin_marks_ready_or_declines_a_topic(client, seeded, db_session_maker) -> None:  # noqa: F811
    assert (await client.get("/admin/lecture-requests")).status_code in (401, 403)
    async with db_session_maker() as session:
        admin = await session.get(User, seeded["beta"].id)
        admin.is_admin = True
        await session.commit()
        await create_lecture(McpContext(user=admin, session=session), CreateLectureArgs(slug="prefix-sum", **CONTENT))
        await _ask(session, admin.id, "React hooks")
        totals = await _ask(session, admin.id, "Running totals")
        await _ask(session, seeded["other"].id, "running total")
    app.dependency_overrides[get_admin_user] = lambda: admin  # the client fixture clears it

    queue = (await client.get("/admin/lecture-requests")).json()
    assert [(t["topic"], t["asked_by"]) for t in queue["topics"]] == [("Running totals", 2), ("React hooks", 1)]
    assert queue["lectures"] == [{"slug": "prefix-sum", "title": "Prefix Sums"}]

    url = f"/admin/lecture-requests/{totals}"
    assert (await client.post(f"{url}/ready", json={"lecture_slug": "nope"})).status_code == 400
    assert (await client.post(f"{url}/ready", json={"lecture_slug": "prefix-sum"})).json() == {"answered": 2}
    hooks = (await client.get("/admin/lecture-requests")).json()["topics"][0]["request_id"]
    assert (await client.post("/admin/lecture-requests/9999/decline", json={"reason": "Not a pattern."})).status_code == 404
    assert (await client.post(f"/admin/lecture-requests/{hooks}/decline", json={"reason": "   "})).status_code == 400
    assert (await client.post(f"/admin/lecture-requests/{hooks}/decline", json={"reason": "Not a pattern."})).json() == {"answered": 1}
    assert (await client.get("/admin/lecture-requests")).json()["topics"] == []
    mine = {r["topic"]: r for r in (await client.get("/leetcode/lectures")).json()["requests"]}
    assert mine["React hooks"]["reason"] == "Not a pattern." and mine["React hooks"]["unseen"]
    assert (await client.post("/leetcode/lectures/requests/seen", json={})).status_code == 400
    seen = await client.post("/leetcode/lectures/requests/seen", json={"request_id": mine["React hooks"]["id"]})
    assert seen.status_code == 204
    mine = {r["topic"]: r for r in (await client.get("/leetcode/lectures")).json()["requests"]}
    assert not mine["React hooks"]["unseen"] and mine["Running totals"]["unseen"]

    # The connector can do both as well.
    async with db_session_maker() as session:
        ctx = McpContext(user=await session.get(User, seeded["beta"].id), session=session)
        ready = await answer_lecture_request(ctx, AnswerRequestArgs(request_id=await _ask(session, 1, "Cumulative sums"), lecture="prefix-sum"))
        assert ready["people_told"] == 1 and ready["url"].endswith("?lecture=prefix-sum")
        no = await reject_lecture_request(ctx, RejectRequestArgs(request_id=await _ask(session, 1, "CSS grid"), reason="Not a pattern."))
        assert no["status"] == "rejected"


@pytest.mark.asyncio
async def test_a_lecture_lists_its_practice_questions(client, seeded, db_session_maker) -> None:  # noqa: F811
    async with db_session_maker() as session:
        admin = await session.get(User, seeded["beta"].id)
        admin.is_admin = True
        await trail_content.upsert_topic(session, trail_content.TopicIn(
            slug="practice-land", title="Practice land", subtopics=[trail_content.SubtopicIn(
                slug="practice-path", title="Practice path", lecture_slug="prefix-sum",
                pool={"Medium": ["contiguous-array"], "Easy": ["two-sum", "find-pivot-index"]}, rounds=["Easy"],
            )]))
        await session.commit()
        ctx = McpContext(user=admin, session=session)
        for slug in ("prefix-sum", "kadane"):
            await create_lecture(ctx, CreateLectureArgs(slug=slug, **CONTENT))

    prefix = (await client.get("/leetcode/lectures/prefix-sum")).json()
    practice = prefix["practice"]
    assert [p["difficulty"] for p in practice] == ["Easy", "Easy", "Medium"]
    assert practice[-1] == {"slug": "contiguous-array", "title": "Contiguous Array", "difficulty": "Medium"}
    kadane = (await client.get("/leetcode/lectures/kadane")).json()
    assert len(kadane["practice"]) == len(HAND_PICKED["kadane"])
    assert kadane["problem_slug"] not in {p["slug"] for p in kadane["practice"]}


def _with_plan(**plan):
    steps = [{"pointers": [{"name": "i", "on": "nums", "at": 0}]}, {"note": "O(n)", "say": "The plan never speaks."}]
    words = [{"say": "Start at the 2, it is O(n)."}, {"say": "Then dp[i]."}]
    old = [{**w, "strokes": [{"points": [1, 1, 9, 9]}], "labels": []} for w in words]
    board = {"structures": [{"id": "nums", "kind": "array", "values": [2, 7]}], "steps": steps, **plan}
    return {"title": "T", "theory_frames": [dict(f) for f in old], "frames": [dict(f) for f in old], "board": board}


def test_a_planned_board_replaces_the_ink_but_never_the_words():
    lecture = _with_plan()
    said = ls.spoken_lines(lecture)
    drawn = ls.relayout_lecture(lecture)
    assert any(label["text"] == "7" and "size" in label for label in drawn["frames"][0]["labels"])
    assert ls.spoken_lines(drawn) == said  # recordings are keyed on these
    assert "board" not in drawn  # the plan is not sent to the player
    assert drawn["theory_frames"][0]["strokes"][0]["points"] == [1, 1, 9, 9]  # no plan: the old ink stays


@pytest.mark.parametrize("plan", [{"steps": [{}]}, {"structures": []}])
def test_a_plan_that_does_not_fit_the_words_keeps_the_old_ink(plan):
    drawn = ls.relayout_lecture(_with_plan(**plan))
    assert drawn["frames"][0]["strokes"][0]["points"] == [1, 1, 9, 9]
