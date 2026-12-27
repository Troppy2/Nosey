"""Kojo's whiteboard: a plan without coordinates becomes a board that stays readable."""
from __future__ import annotations

import copy

import pytest

from src.services import whiteboard_layout as wb

TWO_SUM = {
    "example": "nums = [2, 7, 11], target = 9",
    "structures": [{"id": "nums", "kind": "array", "values": [2, 7, 11]}, {"id": "seen", "kind": "map", "values": {}}],
    "steps": [
        {"say": "a", "pointers": [{"name": "i", "on": "nums", "at": 0}], "vars": {"need": 7}, "note": "7 not in seen"},
        {"say": "b", "set": [{"on": "seen", "at": "2", "value": 0}]},
        {"say": "c", "pointers": [{"name": "i", "on": "nums", "at": 1}], "vars": {"need": 2},
         "marks": [{"on": "seen", "at": "2", "style": "good"}], "answer": "return [0, 1]"},
    ],
}
WINDOW = {
    "structures": [{"id": "s", "kind": "string", "values": "abcabcbb"}, {"id": "seen", "kind": "set", "values": []}],
    "steps": [
        {"say": "a", "window": {"on": "s", "from": 0, "to": 2, "label": "len 3"}, "push": [{"on": "seen", "value": c} for c in "abc"],
         "pointers": [{"name": "l", "on": "s", "at": 0}, {"name": "r", "on": "s", "at": 2}], "vars": {"best": 3}},
        {"say": "b", "window": {"on": "s", "from": 1, "to": 3}, "pop": {"on": "seen", "value": "a"},
         "pointers": [{"name": "l", "on": "s", "at": 7}, {"name": "r", "on": "s", "at": 8}]},
    ],
}
ISLANDS = {
    "structures": [{"id": "grid", "kind": "grid", "rows": [[1, 1, 0, 0]] * 4, "row_labels": list("abcd"), "col_labels": [0, 1, 2, 3]},
                   {"id": "q", "kind": "stack", "values": []}],
    "steps": [
        {"say": "a", "marks": [{"on": "grid", "at": [0, 0], "style": "current"}], "push": {"on": "q", "value": "0,0"}},
        {"say": "b", "marks": [{"on": "grid", "at": [[0, 0], [0, 1]], "style": "done"}], "pop": {"on": "q"}, "vars": {"count": 1}},
        {"say": "c", "marks": [{"on": "grid", "at": [3, 1]}]},
    ],
}
TREE = {
    "structures": [{"id": "root", "kind": "tree", "values": [3, 9, 20, None, None, 15, 7]}, {"id": "q", "kind": "queue", "values": [3]}],
    "steps": [
        {"say": "a", "pointers": [{"name": "node", "on": "root", "at": 0}], "marks": {"on": "root", "at": 0}},
        {"say": "b", "pop": {"on": "q"}, "push": [{"on": "q", "value": 9}, {"on": "q", "value": 20}],
         "marks": [{"on": "root", "at": 0, "style": "done"}, {"on": "root", "at": [1, 2]}], "vars": {"depth": 1}},
    ],
}
GRAPH = {
    "structures": [{"id": "g", "kind": "graph", "nodes": ["A", "B", "C", "D"], "directed": True,
                    "edges": [["A", "B", 4], ["B", "C"], ["C", "D"], ["D", "Z"]]}],
    "steps": [{"say": "a", "pointers": [{"name": "u", "on": "g", "at": "A"}], "marks": {"on": "g", "at": "A"}}],
}
LINKED = {
    "structures": [{"id": "head", "kind": "linked list", "values": [1, 2, 3, 4]}],
    "steps": [{"say": "a", "pointers": [{"name": "cur", "on": "head", "at": 0}]},
              {"say": "b", "links": {"on": "head", "pairs": [[1, 0], [0, 3], [2, 3]]}, "answer": "4 -> 3 -> 2 -> 1"}],
}
ALL = {"two sum": TWO_SUM, "window": WINDOW, "islands": ISLANDS, "tree": TREE, "graph": GRAPH, "linked": LINKED}


def _on_board(frames, at, kind):
    return [p for f in frames[: at + 1] for p in f[kind] if p.get("until", 99) > at]


def _box(label):
    size = label["size"]
    w = min(label["w"], len(label["text"]) * size * wb.CHAR_W)
    # A label squeezed into its room is smaller in both directions.
    size *= w / (len(label["text"]) * size * wb.CHAR_W)
    x = label["x"] - (w / 2 if label["align"] == "middle" else w if label["align"] == "end" else 0)
    return x, label["y"] - size, x + w, label["y"]


@pytest.mark.parametrize("name", list(ALL))
def test_board_stays_inside_and_writing_never_overlaps(name):
    frames = wb.compile_board(ALL[name])
    assert len(frames) == len(ALL[name]["steps"])
    for at in range(len(frames)):
        for stroke in _on_board(frames, at, "strokes"):
            assert len(stroke["points"]) >= 4
            # Nothing was clamped flat against an edge of the board.
            assert all(0 < x < 100 for x in stroke["points"][::2]) and all(0 < y < 60 for y in stroke["points"][1::2])
        boxes = []
        for label in _on_board(frames, at, "labels"):
            box = _box(label)
            assert box[0] >= 0 and box[1] >= 0 and box[2] <= 100 and box[3] <= 60, label
            for text, other in boxes:
                clash = box[0] < other[2] - 0.05 and other[0] < box[2] - 0.05 and box[1] < other[3] - 0.05 and other[1] < box[3] - 0.05
                assert not clash, (name, at, label["text"], text)
            boxes.append((label["text"], box))


def test_only_what_changed_is_erased_and_redrawn():
    frames = wb.compile_board(TWO_SUM)
    assert not any(f["clear"] for f in frames)
    # The pointer moves and "need" changes; the array is drawn once.
    assert sum(label["text"] == "11" for f in frames for label in f["labels"]) == 1
    old = [label for label in frames[0]["labels"] if label["text"] == "i"]
    assert old[0]["until"] == 2
    need = [(i, label["text"], label.get("until")) for i, f in enumerate(frames) for label in f["labels"] if label["color"] == "red" and label["text"] in "72"]
    assert (0, "7", 2) in need
    # The note belongs to its step.
    assert next(label for label in frames[0]["labels"] if label["text"] == "7 not in seen")["until"] == 1


def _links(pairs, first=None):
    steps = [{"say": "a"}, *([{"say": "b", "links": {"on": "h", "pairs": first}}] if first else []),
             {"say": "c", "links": {"on": "h", "pairs": pairs}}]
    frames = wb.compile_board({"structures": [{"id": "h", "kind": "list", "values": [5, 2, 13, 3]}], "steps": steps})
    return [p for p in _on_board(frames, len(frames) - 1, "strokes")]


def test_changing_one_arrow_keeps_the_others():
    # A plan names only the arrow it moves; 13 -> 3 used to vanish with it.
    reds = [p for p in _links([[0, 2]]) if p.get("color") == "red"]
    inks = lambda ps: len([p for p in ps if p.get("color") == "ink"])
    assert len(reds) == 2 and len(reds[0]["points"]) > 36
    # Cutting 13 -> 3 takes one more arrow (a line and its head) off the board.
    assert inks(_links([[0, 2]])) - inks(_links([[0, 2], [2, None]])) == 2


@pytest.mark.parametrize("kind", ["stack", "queue", "set"])
def test_contents_written_out_whole_are_drawn(kind):
    # Kojo often writes the stack as it now is instead of pushing and popping.
    steps = [{"say": "a", "set": [{"on": "st", "value": [5, 2]}]}, {"say": "b", "set": [{"on": "st", "value": [13]}]}]
    frames = wb.compile_board({"structures": [{"id": "st", "kind": kind, "values": []}], "steps": steps})
    texts = lambda at: {p["text"] for p in _on_board(frames, at, "labels")}
    assert {"5", "2"} <= texts(0) and "13" in texts(1) and not {"5", "2"} & texts(1)


def test_a_removed_node_loses_its_arrows():
    step = {"say": "b", "links": {"on": "h", "pairs": [[0, 2]]}, "marks": {"on": "h", "at": 1, "style": "done"}}
    data = {"structures": [{"id": "h", "kind": "list", "values": [5, 2, 13, 3]}]}
    board = lambda s: len(_on_board(wb.compile_board({**data, "steps": [{"say": "a"}, s]}), 1, "strokes"))
    kept = {**step, "marks": {"on": "h", "at": 3, "style": "bad"}}
    # 2 -> 13 goes with the crossed off 2; 13 -> 3 stays. An arrow is a line and a head.
    assert board(step) == board(kept) - 2


def test_a_list_with_no_nodes_is_left_off_the_board():
    frames = wb.compile_board({"structures": [{"id": "head", "kind": "list", "values": [1, 2]}, {"id": "rev", "kind": "list", "values": []}],
                               "steps": [{"say": "a", "pointers": [{"name": "cur", "on": "rev", "at": 0}]}, {"say": "b"}]})
    assert "rev" not in [p["text"] for p in _on_board(frames, 1, "labels")]


def test_empty_helper_is_drawn_when_first_used():
    frames = wb.compile_board(TWO_SUM)
    assert not any(label["text"] == "seen" for label in frames[0]["labels"])
    assert any(label["text"] == "seen" for label in frames[1]["labels"])


def test_drawing_order_is_shape_then_contents_then_pointer():
    first = wb.compile_board(TWO_SUM)[0]
    box = min(first["strokes"], key=lambda s: s["o"])["o"]
    order = {label["text"]: label["o"] for label in first["labels"]}
    assert box < order["11"] < order["i"] < order["need ="]
    everything = sorted(p["o"] for p in first["strokes"] + first["labels"])
    assert everything == list(range(len(everything)))


def test_visited_marks_stay_and_current_ones_do_not():
    frames = wb.compile_board(ISLANDS)
    blue = [s for s in _on_board(frames, 2, "strokes") if s["color"] == "blue"]
    assert len(blue) == 1  # only the cell of this step
    crossed = [s for s in frames[1]["strokes"] if len(s["points"]) == 4 and "until" not in s and s["color"] == "ink"]
    assert len(crossed) >= 2


def test_bad_references_are_dropped_and_junk_draws_nothing():
    data = copy.deepcopy(TWO_SUM)
    data["steps"][0].update(marks=[{"on": "nope", "at": 0}, {"on": "nums", "at": 99}, "x"], window={"on": "nums", "from": 2, "to": 0},
                            push=[{"on": "nums"}], pop={"on": "seen", "value": "zz"}, set=[{"on": "nums", "at": "x", "value": 1}])
    assert len(wb.compile_board(data)) == 3
    for junk in (None, [], {}, {"structures": [], "steps": []}, {"structures": [{"kind": "grid"}], "steps": [{}]},
                 {"structures": "x", "steps": 4}, {"structures": [{"kind": "tree", "values": [None]}], "steps": [{"say": "a"}]}):
        assert wb.compile_board(junk) == []


def test_compiling_does_not_change_the_plan():
    before = copy.deepcopy(ALL)
    for name in ALL:
        assert wb.compile_board(ALL[name]) == wb.compile_board(ALL[name])
    assert ALL == before


def _texts(frames, at):
    return {label["text"]: label for label in _on_board(frames, at, "labels")}


def test_a_union_hangs_one_tree_under_another_and_moves_nothing_sideways():
    frames = wb.compile_board({
        "structures": [{"id": "f", "name": " ", "kind": "forest", "nodes": ["a", "b", "c"], "parents": ["a", "a", "c"]}],
        "steps": [{}, {"set": {"on": "f", "at": "c", "value": "b"}}, {"set": {"on": "f", "at": "a", "value": "c"}}],
    })
    before, after = _texts(frames, 0), _texts(frames, 1)
    assert before["a"]["y"] == before["c"]["y"] < before["b"]["y"]  # two roots, b under a
    assert after["a"]["y"] < after["b"]["y"] < after["c"]["y"]
    assert [after[n]["x"] for n in "abc"] == [before[n]["x"] for n in "abc"]
    assert len(frames[1]["labels"]) == 1  # only c is written again
    # A loop has no root to draw under, so that step changes nothing.
    assert not frames[2]["strokes"] and not frames[2]["labels"]


def test_picked_graph_edges_turn_green_and_a_new_one_is_added_in_red():
    plan = copy.deepcopy(GRAPH)
    plan["steps"] = [{}, {"links": {"on": "g", "pairs": [["A", "B"]]}}, {"links": {"on": "g", "pairs": [["C", "A"]]}}]
    frames = wb.compile_board(plan)
    assert {s["color"] for s in frames[1]["strokes"]} == {"green"}
    assert {s["color"] for s in frames[2]["strokes"]} == {"red"}
    assert "until" not in frames[1]["strokes"][0]  # the picked edge stays picked


def test_a_random_pointer_is_a_second_arrow_and_the_next_arrows_stay():
    lists = [{"id": "old", "kind": "list", "values": ["A", "B", "C"]}, {"id": "new", "kind": "list", "values": ["a", "b", "c"], "later": True}]
    frames = wb.compile_board({"structures": lists, "steps": [
        {"links": {"on": "old", "pairs": [[2, 0]], "extra": True}},
        {"ties": {"on": "old", "to": "new"}},
    ]})
    assert "a" not in _texts(frames, 0) and "a" in _texts(frames, 1)  # drawn when first touched
    assert not any("until" in s for s in frames[0]["strokes"])
    assert sum(s["color"] == "red" for s in frames[0]["strokes"]) == 2  # the curve and its head
    ties = [s["points"] for s in frames[1]["strokes"] if s["color"] == "blue"]
    assert len(ties) == 3 and all(p[1] < p[3] for p in ties)
