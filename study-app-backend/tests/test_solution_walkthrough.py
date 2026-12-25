"""KojoCode solution walkthrough: normalization and the cached route."""
from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from src.services import solution_walkthrough as sw
from tests.test_mcp_connector import client, seeded  # noqa: F401  (fixtures)

SCRIPT = {
    "title": "Hash map",
    "breakdown": ["We get nums and a target.", "Return two indexes."],
    "key_points": ["Find a pair"],
    "approaches": [
        {"name": "Brute force", "time": "O(n^2)", "space": "O(1)", "verdict": "too slow", "idea": "Try pairs.", "why": "Slow.", "say": "x"},
        {"name": "Hash map", "time": "O(n)", "space": "O(n)", "verdict": "OPTIMAL", "idea": "Store seen.", "why": "One pass.", "say": "y"},
    ],
    "code": [
        {"line": "", "say": ""},
        {"line": "class Solution:", "say": ""},
        {"line": "    def twoSum(self, nums, target):", "say": "Method."},
        {"line": "        return []", "say": "Done."},
    ],
    "time_complexity": "O(n)", "space_complexity": "O(n)", "complexity_say": "One pass.",
}
SKETCH = {"frames": [
    {"say": "Array.", "strokes": [{"points": [0, 0, 500, 10, 20], "color": "purple"}, {"points": [1]}],
     "labels": [{"x": 5, "y": 5, "text": "2"}, {"x": "bad", "y": 1, "text": "z"}]},
    {"say": "empty", "strokes": [], "labels": []},
]}


def test_normalize_script_and_sketch():
    script = sw.normalize_script(SCRIPT)
    assert script["code"][0]["line"] == "class Solution:"
    assert script["approaches"][1]["verdict"] == "optimal" and sw.is_usable(script)
    frames = sw.normalize_sketch(SKETCH)
    assert len(frames) == 1
    stroke = frames[0]["strokes"][0]
    assert stroke["points"] == [0.0, 0.0, 100.0, 10.0] and stroke["color"] == "ink"
    assert [label["text"] for label in frames[0]["labels"]] == ["2"]


def test_a_breakdown_sent_as_one_string_is_never_read_letter_by_letter():
    script = sw.normalize_script({**SCRIPT, "breakdown": "We want two numbers. They add to 9!"})
    assert script["breakdown"] == ["We want two numbers.", "They add to 9!"]


def test_the_optimal_approach_always_goes_last():
    script = sw.normalize_script({**SCRIPT, "approaches": SCRIPT["approaches"][::-1]})
    assert [a["verdict"] for a in script["approaches"]] == ["too slow", "optimal"]


def test_code_entries_holding_two_lines_are_split_and_the_checked_solution_wins():
    code = [{"line": "class Solution:\n    def f(self, n):", "say": "Hi."}, {"line": "while n:", "say": "Why."},
            {"line": "        n -= 1", "say": ""}, {"line": "        return n", "say": "Out."}]
    split = sw.normalize_script({**SCRIPT, "code": code})
    assert [c["line"] for c in split["code"]][:2] == ["class Solution:", "    def f(self, n):"]
    assert not sw.is_usable(split)  # bad indentation never gets saved
    solution = "class Solution:\n    def f(self, n):\n        while n:\n            n -= 1\n        return n"
    fixed = sw.normalize_script({**SCRIPT, "code": code, "solution": solution})
    assert sw.code_text(fixed) == solution and sw.is_usable(fixed)
    assert [c["say"] for c in fixed["code"]] == ["Hi.", "", "Why.", "", "Out."]


def test_voice_pass_keeps_facts_and_only_speaks_where_it_matters():
    walk = {**sw.normalize_script(SCRIPT), "frames": [{"say": "Look at 2."}, {"say": "Then 7."}],
            "board": {"steps": [{"say": "Look at 2."}, {"say": "Then 7."}]}}
    lines = {"b1": "So, two numbers.", "b2": "We want 99 of them.", "a1": ["You'd try pairs.", "It drags."], "d1": "The 2 needs a friend.",
             "d2": "And there's the 7.", "c2": "We hand back spots.", "c3": "That's it.", "e1": "One trip."}
    assert sw.apply_voice(walk, {"lines": lines}, "Two Sum")
    assert walk["breakdown"] == ["So, two numbers.", "Return two indexes."]  # 99 came from nowhere
    assert walk["approaches"][0]["say"] == "You'd try pairs. It drags."
    assert [f["say"] for f in walk["frames"]] == [s["say"] for s in walk["board"]["steps"]] == ["The 2 needs a friend.", "And there's the 7."]
    assert [c["say"] for c in walk["code"]] == ["", "We hand back spots.", "That's it."]
    merged = {k: v for k, v in lines.items() if k != "d2"} | {"d1": "Both at once.", "b1": "Again."}
    assert sw.apply_voice(walk, merged, "")  # no wrapper, and a drawing step missing
    assert walk["breakdown"][0] == "Again." and walk["frames"][0]["say"] == "The 2 needs a friend."
    before = walk["breakdown"]
    assert not sw.apply_voice(walk, {"lines": {"b1": "Only one."}}, "") and walk["breakdown"] == before


@pytest.mark.parametrize("raw, said", [
    ("Since 3 < 8, max_val = 8", "Since 3 is less than 8, max val is 8"),
    ("5 -> 2 \u2192 13", "5, then 2, then 13"),
    ("It is O(n^2), not `O(n)`", "It is O of n squared, not O of n"),
    ("Look at nums[i], start at -\u221e", "Look at nums at i, start at negative infinity"),
    ("We don't stop, so 9 stays.", "We don't stop, so 9 stays."),
])
def test_spoken_lines_carry_no_symbols(raw, said):
    from src.services.whiteboard_layout import spoken

    assert spoken(raw) == said


@pytest.mark.asyncio
async def test_an_older_script_is_recorded_again_once_and_still_plays_if_that_fails(client, db_session_maker, seeded):  # noqa: F811
    import json
    from src.models.lc_sync import LCSolutionArticle

    old = {**sw.normalize_script({**SCRIPT, "title": "Old"}), "frames": [], "script_v": 1}
    async with db_session_maker() as session:
        session.add(LCSolutionArticle(user_id=seeded["beta"].id, problem_slug="two-sum", approach_rank=1,
                                     title="Old", solution_code="kept", walkthrough_json=json.dumps(old)))
        await session.commit()
    body = {"title": "Two Sum", "statement": "Find two numbers."}
    script = AsyncMock(side_effect=[RuntimeError("down"), SCRIPT])
    with patch("src.services.llm_service.LLMService.generate_walkthrough_script", script), \
         patch("src.services.llm_service.LLMService.generate_walkthrough_sketch", AsyncMock(return_value=BOARD)):
        titles = [(await client.post("/leetcode/walkthrough/two-sum", json=body)).json()["walkthrough"]["title"] for _ in range(3)]
    assert titles == ["Old", "Hash map", "Hash map"] and script.await_count == 2


@pytest.mark.asyncio
async def test_walkthrough_route_builds_once_then_caches(client) -> None:  # noqa: F811
    script = AsyncMock(return_value=SCRIPT)
    sketch = AsyncMock(side_effect=RuntimeError("sketch down"))
    body = {"title": "Two Sum", "statement": "Find two numbers that add to target."}
    with patch("src.services.llm_service.LLMService.generate_walkthrough_script", script), \
         patch("src.services.llm_service.LLMService.generate_walkthrough_sketch", sketch):
        first = await client.post("/leetcode/walkthrough/two-sum", json=body)
        assert first.status_code == 200, first.text
        assert first.json()["walkthrough"]["frames"] == []  # failed sketch keeps the rest
        assert first.json()["solution_code"].startswith("class Solution:")
        again = await client.post("/leetcode/walkthrough/two-sum", json=body)
        assert again.json() == first.json()
    assert script.await_count == 1
    assert (await client.post("/leetcode/walkthrough/two-sum!", json=body)).status_code in (400, 404)
    assert (await client.post("/leetcode/walkthrough/other", json={})).status_code == 400


@pytest.mark.asyncio
async def test_audio_records_every_line_in_one_voice_then_caches(client) -> None:  # noqa: F811
    speak = AsyncMock(side_effect=lambda _client, text, voice: f"{voice}:{text}".encode())
    body = {"voice": "am_michael", "lines": ["Let's solve Two Sum.", "Store what we have seen."]}
    with patch("src.services.speech_service.SpeechService.synthesize_strict", speak):
        first = await client.post("/leetcode/walkthrough/two-sum/audio", json=body)
        assert first.status_code == 200, first.text
        again = await client.post("/leetcode/walkthrough/two-sum/audio", json=body)
    import base64
    clips = [base64.b64decode(c).decode() for c in first.json()["clips"]]
    assert clips == ["am_michael:Let's solve Two Sum.", "am_michael:Store what we have seen."]
    assert again.json() == first.json() and speak.await_count == 2  # second call served from cache

    fail = AsyncMock(side_effect=__import__("src.utils.exceptions", fromlist=["LLMException"]).LLMException("down"))
    with patch("src.services.speech_service.SpeechService.synthesize_strict", fail):
        res = await client.post("/leetcode/walkthrough/two-sum/audio", json={"voice": "af_bella", "lines": ["Hi."]})
    assert res.status_code == 503
    bad = await client.post("/leetcode/walkthrough/two-sum/audio", json={"voice": "evil", "lines": ["Hi."]})
    assert bad.status_code == 422


def _frame(labels, strokes=(), clear=False):
    return {"say": "s", "clear": clear, "strokes": [{"points": list(p), "color": "ink"} for p in strokes],
            "labels": [{"x": x, "y": y, "text": t} for x, y, t in labels]}


def test_rewriting_a_spot_erases_the_old_label_and_clashes_nudge():
    frames = sw.normalize_sketch({"frames": [
        _frame([(60, 15, "count=1"), (60, 30, "start")]),
        _frame([(60, 15, "count=2")]),            # same spot: erases count=1
        _frame([(61, 31, "visit (1,3)")]),        # overlaps "start" lower down: rewrite too
    ]})
    first = frames[0]["labels"]
    assert first[0]["until"] == 1 and first[1]["until"] == 2
    assert "until" not in frames[1]["labels"][0]
    assert not any(f["clear"] for f in frames)


def test_tiny_scribble_becomes_a_circle_and_arrow_heads_stay():
    frames = sw.normalize_sketch({"frames": [_frame([], [(14, 14, 16, 14, 16, 16, 14, 16, 14, 14), (22, 14, 20, 12)])]})
    circle, head = frames[0]["strokes"]
    xs = circle["points"][0::2]
    assert len(xs) == 13 and max(xs) - min(xs) > 6
    assert head["points"] == [22.0, 14.0, 20.0, 12.0]


def test_relayout_is_idempotent():
    walk = {"frames": [_frame([(60, 15, "a")]), _frame([(60, 15, "b")])]}
    once = sw.relayout(walk)
    import copy
    twice = sw.relayout(copy.deepcopy(once))
    assert once == twice


def test_authored_partition_solution_matches_all_valid_cuts():
    from itertools import product
    from src.services.partition_labels_walkthrough import partition_labels_walkthrough

    walk = partition_labels_walkthrough()
    namespace = {}
    exec(sw.code_text(walk), namespace)
    solve = namespace["Solution"]().partitionLabels
    assert solve("abacbcde") == [6, 1, 1]
    assert solve("ababcbacadefegdehijhklij") == [9, 7, 8]
    assert solve("") == []
    for n in range(1, 7):
        for chars in product("abc", repeat=n):
            text = "".join(chars)
            # A cut is valid exactly when its prefix and suffix share no letter.
            cuts = [i for i in range(1, n) if not (set(text[:i]) & set(text[i:]))]
            boundaries = [0, *cuts, n]
            assert solve(text) == [b - a for a, b in zip(boundaries, boundaries[1:])]


def test_authored_lesson_timing_and_diagram_bounds():
    from src.services.partition_labels_walkthrough import partition_labels_walkthrough

    walk = partition_labels_walkthrough()
    lines = ["Let's solve Partition Labels.", *walk["breakdown"],
             *[a["say"] for a in walk["approaches"]], *[f["say"] for f in walk["frames"]],
             *[c["say"] for c in walk["code"]], walk["complexity_say"]]
    duration = sum(max(2.2, len(line.split()) / 2.6 + 0.4) for line in lines) + 2.2
    assert 5 * 60 < duration <= 10 * 60
    assert len(walk["frames"]) == 12
    for frame in walk["frames"]:
        boxes = []
        for label in frame["labels"]:
            box = sw._label_box(label["x"], label["y"], label["text"])
            assert box[0] >= 0 and box[1] >= 0 and box[2] <= 100 and box[3] <= 60
            assert not any(sw._overlap(box, old) for old in boxes)
            boxes.append(box)
        for stroke in frame["strokes"]:
            assert all(0 <= x <= 100 for x in stroke["points"][::2])
            assert all(0 <= y <= 60 for y in stroke["points"][1::2])


@pytest.mark.asyncio
async def test_partition_lesson_supersedes_saved_cache_without_generation(client, db_session_maker, seeded):
    from src.models.lc_sync import LCSolutionArticle

    async with db_session_maker() as session:
        session.add(LCSolutionArticle(user_id=seeded["beta"].id, problem_slug="partition-labels",
                                     approach_rank=1, title="Old lesson", solution_code="old",
                                     walkthrough_json='{"breakdown": ["old"]}'))
        await session.commit()
    with patch("src.services.leetcode_service.LeetCodeService.generate_walkthrough", new_callable=AsyncMock) as generate:
        response = await client.post("/leetcode/walkthrough/partition-labels", json={})
        assert response.status_code == 200, response.text
        data = response.json()
        assert "earliest safe cut" in data["walkthrough"]["title"]
        assert len(data["walkthrough"]["frames"]) == 12
        assert "def partitionLabels" in data["solution_code"]
        generate.assert_not_awaited()


BOARD = {
    "structures": [{"id": "nums", "kind": "array", "values": [2, 7]}],
    "steps": [{"say": "Look at the 2.", "pointers": [{"name": "i", "on": "nums", "at": 0}]}],
}


@pytest.mark.asyncio
async def test_old_sketch_is_redrawn_once_and_a_failure_serves_the_old_one(client, db_session_maker, seeded):  # noqa: F811
    import json
    from src.models.lc_sync import LCSolutionArticle

    old = {**sw.normalize_script(SCRIPT), "frames": sw.normalize_sketch(SKETCH)}
    async with db_session_maker() as session:
        session.add(LCSolutionArticle(user_id=seeded["beta"].id, problem_slug="two-sum", approach_rank=1,
                                     title="Old", solution_code="kept", walkthrough_json=json.dumps(old)))
        await session.commit()
    body = {"title": "Two Sum", "statement": "Find two numbers."}
    script = AsyncMock()
    sketch = AsyncMock(side_effect=[RuntimeError("down"), BOARD])
    with patch("src.services.llm_service.LLMService.generate_walkthrough_script", script), \
         patch("src.services.llm_service.LLMService.generate_walkthrough_sketch", sketch):
        failed = (await client.post("/leetcode/walkthrough/two-sum", json=body)).json()["walkthrough"]
        assert failed["frames"] == old["frames"]
        redrawn = (await client.post("/leetcode/walkthrough/two-sum", json=body)).json()
        assert redrawn["solution_code"] == "kept"
        assert redrawn["walkthrough"]["sketch_v"] == 2 and redrawn["walkthrough"]["breakdown"] == old["breakdown"]
        again = (await client.post("/leetcode/walkthrough/two-sum", json=body)).json()
        assert again == redrawn
    script.assert_not_awaited()
    assert sketch.await_count == 2
