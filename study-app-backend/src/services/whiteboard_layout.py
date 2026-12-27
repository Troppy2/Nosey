"""Turns Kojo's whiteboard plan into pen strokes.

The model is good at saying WHAT is on the board ("array nums, pointer l at 0, seen
gets 2") and bad at guessing coordinates, so it only sends the first. This module
works out where everything goes, the way a teacher uses a board: the input large on
the left, running values in a column on the right, one line of notes at the bottom.

Space is reserved up front for everything that will ever be drawn, so nothing moves
and nothing overlaps. Each step is then compared with the one before it: what went
away is rubbed out (`until`), what is new is drawn in writing order (`o`), and what
did not change stays where it is. The board is never wiped in the middle.

Output frames keep the WalkFrame shape ({say, clear, strokes, labels}). Board labels
also carry size (cap height), w (room they must fit in) and align.
"""
from __future__ import annotations

import math
import re
from typing import Any, Callable, Optional

SKETCH_VERSION = 2
W, H = 100.0, 60.0
MAX_STEPS = 8
MAX_STRUCTURES = 4
MAX_CELLS = 14
MAX_GRID = 9
MAX_TREE_DEPTH = 5
MAX_SLOTS = 10
MAX_VARS = 6
CHAR_W = 0.8  # width of a pen letter relative to its cap height

MAIN_KINDS = ("array", "grid", "tree", "graph", "forest", "list", "queue", "timeline")
SIDE_KINDS = ("map", "set", "stack")
KIND_ALIASES = {
    "string": "array", "dp": "array", "matrix": "grid", "table": "grid", "hashmap": "map", "dict": "map",
    "hash map": "map", "hashset": "set", "hash set": "set", "deque": "queue", "linked_list": "list",
    "linkedlist": "list", "linked list": "list", "binary tree": "tree", "bst": "tree", "heap": "tree",
}
# Drawings read best in the middle of their space; a row of cells starts at the left, like writing.
CENTERED = ("grid", "tree", "graph", "forest", "timeline", "map", "set", "stack")
MARK_COLORS = {"current": "blue", "good": "green", "bad": "red", "done": "ink"}
POINTER_COLORS = ("red", "blue", "green", "ink")

Item = dict[str, Any]
Board = dict[str, Item]


def _s(value: Any, limit: int) -> str:
    if value is None:
        return ""
    if value is True or value is False:
        return "T" if value else "F"
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if isinstance(value, (list, tuple)):
        value = ",".join(_s(v, limit) for v in value)
    return " ".join(str(value).split())[:limit]


def _list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _dicts(value: Any) -> list[dict[str, Any]]:
    if isinstance(value, dict):
        value = [value]
    return [v for v in _list(value) if isinstance(v, dict)]


def _int(value: Any) -> Optional[int]:
    try:
        return int(value)
    except (TypeError, ValueError, OverflowError):
        return None


def _num(value: Any, other: Any) -> Any:
    try:
        n = float(value)
    except (TypeError, ValueError, OverflowError):
        return other
    return n if math.isfinite(n) else other


def _text_w(text: str, size: float) -> float:
    return max(1, len(text)) * size * CHAR_W


# ---------------------------------------------------------------- drawing parts


def _line(points: list[float], color: str = "ink") -> dict[str, Any]:
    return {"points": points, "color": color}


def _label(x: float, y: float, text: str, size: float, w: float, color: str = "ink", align: str = "middle") -> dict[str, Any]:
    return {"x": x, "y": y, "text": text, "color": color, "size": size, "w": w, "align": align}


def _box(x: float, y: float, w: float, h: float, color: str = "ink") -> dict[str, Any]:
    return _line([x, y, x + w, y, x + w, y + h, x, y + h, x, y], color)


def _ring(cx: float, cy: float, rx: float, ry: float, color: str) -> dict[str, Any]:
    points: list[float] = []
    # Starts at the upper right and closes a little past the start, like a hand does.
    for k in range(21):
        a = -math.pi / 3 - 2 * math.pi * k / 19
        points += [cx + rx * math.cos(a), cy + ry * math.sin(a)]
    return _line(points, color)


def _arrow(x0: float, y0: float, x1: float, y1: float, color: str, head: float = 1.3) -> list[dict[str, Any]]:
    a = math.atan2(y1 - y0, x1 - x0)
    p, q = a + 2.6, a - 2.6
    return [
        _line([x0, y0, x1, y1], color),
        _line([x1 + head * math.cos(p), y1 + head * math.sin(p), x1, y1,
               x1 + head * math.cos(q), y1 + head * math.sin(q)], color),
    ]


def _shade(cx: float, cy: float, hw: float, hh: float, rounded: bool, color: str) -> dict[str, Any]:
    """One swipe of a highlighter over a cell (`w` is how wide the pen is)."""
    reach = max(0.1, hw - hh) if rounded else hw * 0.94
    return {"points": [cx - reach, cy, cx + reach, cy], "color": color, "w": hh * 1.88, "cap": "round" if rounded else "butt"}


def _trim(cx: float, cy: float, hw: float, hh: float, tx: float, ty: float, rounded: bool) -> tuple[float, float]:
    """Where a line from the middle of a cell towards (tx, ty) leaves it."""
    dx, dy = tx - cx, ty - cy
    if rounded:
        t = 1 / (math.hypot(dx / hw, dy / hh) or 1)
    else:
        t = min(hw / abs(dx) if dx else 9e9, hh / abs(dy) if dy else 9e9)
    return cx + dx * min(t, 1), cy + dy * min(t, 1)


def _item(strokes: Optional[list] = None, labels: Optional[list] = None) -> Item:
    return {"strokes": strokes or [], "labels": labels or []}


# ------------------------------------------------------------------- structures


class Structure:
    """One thing on the board. `use` flags record which extras it ever needs, so the
    room for them exists from the first step."""

    def __init__(self, sid: str, kind: str, raw: dict[str, Any]):
        self.sid, self.kind = sid, kind
        self.name = _s(raw.get("name") or ("" if raw.get("id") is None else raw.get("id")), 14)
        self.cells: Any = None
        self.appears = 0
        self.uses_pointers = self.uses_window = self.uses_arcs = self.uses_arrows = self.uses_cut = False
        self.pad_left = self.pad_right = False
        self.edges: list[tuple[int, int, str]] = []
        self.up: list[int] = []  # forest only: each node's parent, a root being its own
        self.directed = bool(raw.get("directed"))
        self.row_labels = [_s(v, 5) for v in _list(raw.get("row_labels"))][:MAX_GRID]
        self.row_w = 8.4 if max((len(v) for v in self.row_labels), default=0) > 3 else 5.0
        self.col_labels = [_s(v, 5) for v in _list(raw.get("col_labels"))][:MAX_GRID]
        self.pos: list[tuple[float, float]] = []
        self.crossed: set[int] = set()  # queue entries that were taken out
        self.max_slots = 0
        self.beside = raw.get("beside") is True  # on the same line as the structure before it
        self.lead = 0.0  # a row whose name is written in front of it: the room for that name
        self.name_left = raw.get("name_left") is True and kind in ("array", "queue")
        self.main = kind in MAIN_KINDS or raw.get("main") is True
        self.key_max, self.value_max = (20, 20) if self.main else (8, 10)  # map only
        self.map_w = [10.56, 13.44]  # map only: the two columns
        self.off: set[int] = set()  # graph, tree, timeline: not drawn yet, or no longer
        self.place: dict[int, tuple[float, float]] = {}  # graph only: the author's column and row
        self.text: dict[int, str] = {}  # graph only: what a node says when it is not its id
        self.spots: dict[Any, tuple[float, float, float, float, float, bool]] = {}  # where each cell was drawn
        self.scale = 1.0
        self.levels = 1  # forest only: the deepest it ever gets
        self.widest = 1  # characters in the longest value it ever holds
        values = raw.get("values", raw.get("rows", raw.get("entries", raw.get("nodes"))))
        if isinstance(values, str):
            values = list(values)
        if kind == "grid":
            rows = [list(r) if isinstance(r, (list, str)) else [r] for r in _list(values)][:MAX_GRID]
            width = min(MAX_GRID, max((len(r) for r in rows), default=0))
            self.cells = [[_s(r[c], 5) if c < len(r) else "" for c in range(width)] for r in rows] if width else []
        elif kind == "map":
            pairs = values.items() if isinstance(values, dict) else [p for p in _list(values) if isinstance(p, list) and len(p) == 2]
            self.cells = {_s(k, self.key_max): _s(v, self.value_max) for k, v in pairs}
        elif kind == "tree":
            self.cells = [None if v is None or v == "null" else _s(v, 5) for v in _list(values)]
            self._place_tree()
        elif kind == "graph":
            nodes = [_s(v.get("id") if isinstance(v, dict) else v, 5) for v in _list(values)][:14 if isinstance(raw.get("place"), dict) else 10]
            self.cells = list(dict.fromkeys(n for n in nodes if n))
            self._place_graph(raw)
        elif kind == "forest":
            self.cells = list(dict.fromkeys(n for n in (_s(v, 5) for v in _list(values)) if n))[:10]
            parents = [_s(v, 5) for v in _list(raw.get("parents"))]
            self.up = list(range(len(self.cells)))
            for i, parent in enumerate(parents[:len(self.cells)]):
                self._hang(i, parent)
        elif kind == "timeline":
            self.cells = [bar for bar in map(self._bar, _list(values)) if bar][:MAX_GRID]
            ends = [v for _, a, b in self.cells for v in (a, b)]
            self.span = (_num(raw.get("from"), min(ends, default=0.0)), _num(raw.get("to"), max(ends, default=1.0)))
            ticks = _list(raw.get("ticks")) or sorted(set(ends))
            self.ticks = [v for v in (_num(t, None) for t in ticks) if v is not None and self.span[0] <= v <= self.span[1]][:12]
        else:
            self.cells = [_s(v, 6) for v in _list(values)][:MAX_CELLS]
        self.off = {i for i in (self.index(v) for v in _list(raw.get("hide"))) if isinstance(i, int)} if kind in ("graph", "tree", "timeline") else set()
        # Drawn when a step first touches it: anything empty, unless the plan says otherwise.
        self.start_empty = raw["later"] if isinstance(raw.get("later"), bool) else not self.cells
        self.note_slots()

    def _bar(self, raw: Any) -> Optional[tuple[str, float, float]]:
        """[start, end] or [name, start, end]."""
        if not isinstance(raw, (list, tuple)) or len(raw) not in (2, 3):
            return None
        a, b = _num(raw[-2], None), _num(raw[-1], None)
        if a is None or b is None or b < a:
            return None
        return (_s(raw[0], 10) if len(raw) == 3 else f"{_s(a, 5)} to {_s(b, 5)}", a, b)

    # Positions are in the structure's own units; layout scales them to the board.
    def _place_tree(self) -> None:
        """LeetCode level order: a null has no children listed."""
        values = self.cells
        kids: dict[int, list[Optional[int]]] = {}
        depth: dict[int, int] = {}
        if values and values[0] is not None:
            depth[0] = 0
            queue, nxt = [0], 1
            while queue and nxt < len(values):
                node = queue.pop(0)
                pair: list[Optional[int]] = []
                for _ in range(2):
                    child = None
                    if nxt < len(values):
                        if values[nxt] is not None and depth[node] + 1 < MAX_TREE_DEPTH:
                            child = nxt
                            depth[nxt] = depth[node] + 1
                            queue.append(nxt)
                        nxt += 1
                    pair.append(child)
                kids[node] = pair
        order: list[int] = []

        def walk(node: Optional[int]) -> None:
            if node is None:
                return
            left, right = kids.get(node, [None, None])
            walk(left)
            order.append(node)
            walk(right)

        walk(0 if depth else None)
        rank = {node: i for i, node in enumerate(order)}
        self.pos = [(rank[i], depth[i]) if i in rank else (-1.0, -1.0) for i in range(len(values))]
        self.edges = [(p, c, "") for p, pair in sorted(kids.items()) for c in pair if c is not None]
        if not order:
            self.cells = []

    def _place_graph(self, raw: dict[str, Any]) -> None:
        n = len(self.cells)
        ids = {v: i for i, v in enumerate(self.cells)}
        for e in _list(raw.get("edges")):
            if isinstance(e, dict):
                e = [e.get("from"), e.get("to"), e.get("weight")]
            if isinstance(e, list) and len(e) >= 2:
                a, b = ids.get(_s(e[0], 5)), ids.get(_s(e[1], 5))
                if a is not None and b is not None and a != b and len(self.edges) < 18:
                    self.edges.append((a, b, _s(e[2], 4) if len(e) > 2 else ""))
        labels = raw.get("labels") if isinstance(raw.get("labels"), dict) else {}
        self.text = {ids[_s(v, 5)]: _s(text, 6) for v, text in labels.items() if _s(v, 5) in ids}
        spots = raw.get("place") if isinstance(raw.get("place"), dict) else {}
        spots = {ids[_s(v, 5)]: (_num(at[0], None), _num(at[1], None)) for v, at in spots.items()
                 if _s(v, 5) in ids and isinstance(at, (list, tuple)) and len(at) == 2}
        if n and len(spots) == n and all(v is not None and 0 <= v <= 9 for at in spots.values() for v in at):
            self.place = spots
            self.pos = [(spots[i][0] * 13.0, spots[i][1] * 10.5) for i in range(n)]
            return
        rx, ry = 11 + n * 1.3, 7 + n * 0.8
        self.pos = [(rx * math.cos(-math.pi / 2 + 2 * math.pi * i / max(1, n)),
                     ry * math.sin(-math.pi / 2 + 2 * math.pi * i / max(1, n))) for i in range(n)]

    def _hang(self, node: int, parent: str) -> bool:
        """Points a forest node at a parent. A loop would have no root to draw under."""
        if parent not in self.cells:
            return False
        to = top = self.cells.index(parent)
        while top != node and self.up[top] != top:
            top = self.up[top]
        if top == node and to != node:
            return False
        self.up[node] = to
        return True

    def _depth(self, node: int) -> int:
        depth = 0
        while self.up[node] != node:
            node, depth = self.up[node], depth + 1
        return depth

    def _radius(self, i: int) -> float:
        """Half the width of a node; a placed graph makes room for a word."""
        if not self.place:
            return 3.2
        return max(3.4, 1.3 + len(self.text.get(i, self.cells[i])) * 1.04)

    def note_slots(self) -> None:
        if isinstance(self.cells, (list, dict)):
            self.max_slots = max(self.max_slots, len(self.cells))
        if self.place:
            self.widest = max(self.widest, max(len(self.text.get(i, v)) for i, v in enumerate(self.cells)))
        if self.kind == "map" and self.main:
            for side, texts in enumerate((self.cells.keys(), self.cells.values())):
                self.map_w[side] = max(self.map_w[side], 3.0 + 2.15 * max((len(v) for v in texts), default=0))
        if self.kind == "forest":
            self.levels = max([self.levels, *(self._depth(i) + 1 for i in range(len(self.cells)))])
        if self.kind in ("array", "list", "queue", "grid"):
            flat = [v for row in self.cells for v in row] if self.kind == "grid" else self.cells
            self.widest = max([self.widest, *(len(v) for v in flat)])

    def index(self, at: Any) -> Any:
        """The cell a step refers to, or None when there is no such cell."""
        if self.kind == "grid":
            if isinstance(at, (list, tuple)) and len(at) == 2:
                r, c = _int(at[0]), _int(at[1])
                if r is not None and c is not None and 0 <= r < len(self.cells) and 0 <= c < len(self.cells[0]):
                    return (r, c)
            return None
        if self.kind == "map":
            return _s(at, self.key_max) if _s(at, self.key_max) in self.cells else None
        if self.kind in ("graph", "forest"):
            return self.cells.index(_s(at, 5)) if _s(at, 5) in self.cells else None
        if self.kind == "set" and _s(at, 6) in self.cells:
            return self.cells.index(_s(at, 6))
        if at == "top":
            at = len(self.cells) - 1
        i = _int(at)
        if i is None or not 0 <= i < len(self.cells):
            return None
        return None if self.kind == "tree" and (self.cells[i] is None or self.pos[i][1] < 0) else i

    # -------------------------------------------------------------- measuring

    CELL_H = 7.0
    ROW_H = 5.0

    @property
    def cell_w(self) -> float:
        """Wide enough that a four digit year is written, not squeezed into a blot."""
        return max(8.0, 2.0 + self.widest * 2.5)

    @property
    def grid_w(self) -> float:
        return max(7.0, 1.8 + self.widest * 2.2)

    def size(self) -> tuple[float, float]:
        k = self.kind
        head = 4.6 if self.name and not self.name_left else 0.0
        if k in ("array", "list", "queue"):
            step = self.cell_w + (4.5 if k == "list" else 0)
            w = max(1, self.max_slots) * step - (4.5 if k == "list" else 0)
            w += (self.pad_left + self.pad_right) * self.cell_w + self.lead
            h = head + self.CELL_H + (3.4 if k == "array" else 0)
            h += 6.4 if self.uses_window else 0
            h += 4.0 if self.uses_arcs else 0
            h += 6.4 if self.uses_arrows else 0
            h += 8.4 if self.uses_pointers else 0
            return w, h
        if k == "grid":
            w = len(self.cells[0]) * self.grid_w + (self.row_w if self.row_labels else 0)
            return w, head + len(self.cells) * 6.4 + (3.8 if self.col_labels else 0)
        if k == "tree":
            step = 14.0 if self.uses_pointers else 8.5
            cols = max(p[0] for p in self.pos) + 1
            rows = max(p[1] for p in self.pos) + 1
            return cols * step, head + rows * 9.5 - 1.5
        if k == "graph" and self.place:
            xs, ys = [p[0] for p in self.pos], [p[1] for p in self.pos]
            pad = max(3.4, 1.3 + self.widest * 1.04) * 1.12
            return max(xs) - min(xs) + 2 * pad, head + max(ys) - min(ys) + 8.4 + (7.2 if self.uses_pointers else 0)
        if k == "timeline":
            return 58.0, head + (3.6 if self.uses_cut else 0) + max(1, self.max_slots) * 6.0 + 4.4
        if k == "graph":
            out = 6.0 if self.uses_pointers else 0.0
            xs, ys = [p[0] for p in self.pos], [p[1] for p in self.pos]
            return max(xs) - min(xs) + 7.5 + 2 * out, head + max(ys) - min(ys) + 7.5 + 2 * out
        if k == "forest":
            return len(self.cells) * 9.5, head + self.levels * 11.5 - 3.5
        if k == "map":
            return sum(self.map_w), head + 1 + max(1, self.max_slots) * self.ROW_H
        if k == "set":
            return 24.0, head + 1.5 + math.ceil(max(1, self.max_slots) / 3) * self.ROW_H
        return 11.0, head + max(1, self.max_slots) * self.ROW_H + 1  # stack

    # ---------------------------------------------------------------- drawing

    def draw(self, state: dict[str, Any], x: float, y: float, k: float) -> Board:
        """Everything this structure shows in one step. (x, y) is its top left corner
        and k its scale; keys are stable so unchanged parts are not redrawn."""
        out: Board = {}
        sid = self.sid
        if self.name and not self.name_left:
            out[f"{sid}:name"] = _item(labels=[_label(x, y + 2.9 * k, self.name, 2.6 * k, _text_w(self.name, 2.6 * k) + 1, align="start")])
            y += 4.6 * k
        self.spots, self.scale = {}, k
        marks: dict[Any, str] = state["marks"].get(sid, {})
        pointers: dict[Any, list[str]] = state["pointers"].get(sid, {})
        getattr(self, f"_draw_{'row' if self.kind in ('array', 'list', 'queue') else self.kind}")(out, state, x, y, k, marks, pointers)
        for at, color in state["shades"].get(sid, {}).items():
            if at in self.spots:
                cx, cy, hw, hh, _, rounded = self.spots[at]
                if color == "line":
                    strokes = [_line([cx - hw, cy + hh + low, cx + hw, cy + hh + low - 0.2], "green") for low in (0.9 * k, 1.35 * k)]
                else:
                    strokes = [_shade(cx, cy, hw, hh, rounded, color)]
                out[f"{sid}:shade:{at}:{cy:.1f}:{color}"] = _item(strokes)
        return out

    def _mark(self, out: Board, key: Any, style: str, cx: float, cy: float, rx: float, ry: float) -> None:
        if style == "done":
            strokes = [_line([cx - rx * 0.8, cy + ry * 0.8, cx + rx * 0.8, cy - ry * 0.8])]
        else:
            strokes = [_ring(cx, cy, rx, ry, MARK_COLORS[style])]
        out[f"{self.sid}:mark:{key}:{style}"] = _item(strokes)

    def _cell_text(self, out: Board, key: Any, text: str, cx: float, cy: float, size: float, w: float) -> None:
        if text:
            out[f"{self.sid}:cell:{key}:{text}"] = _item(labels=[_label(cx, cy + size / 2, text, size, w)])

    def _draw_row(self, out: Board, state: dict, x: float, y: float, k: float, marks: dict, pointers: dict) -> None:
        sid, cw, ch = self.sid, self.cell_w * k, self.CELL_H * k
        gap = 4.5 * k if self.kind == "list" else 0.0
        x += cw * self.pad_left + self.lead * k
        n = len(self.cells)

        def mid(i: int) -> float:
            return x + i * (cw + gap) + cw / 2

        window = state["windows"].get(sid)
        if self.uses_window:
            if window:
                a, b, text = window
                wy = y + 5.4 * k
                strokes = [_line([mid(a) - cw * 0.42, wy, mid(a) - cw * 0.42, wy - 1.4 * k,
                                  mid(b) + cw * 0.42, wy - 1.4 * k, mid(b) + cw * 0.42, wy], "blue")]
                labels = []
                if text:
                    room = max(cw * (b - a + 1), 2 * min(mid(a) - x + cw / 2, x + n * cw - mid(b) + cw / 2, 9 * k))
                    labels.append(_label((mid(a) + mid(b)) / 2, wy - 2.2 * k, text, 2.2 * k, room, "blue"))
                out[f"{sid}:window:{a}:{b}:{text}"] = _item(strokes, labels)
            y += 6.4 * k
        if self.uses_arcs:
            y += 4.0 * k
        if self.uses_arrows:
            y += 6.4 * k
        if self.name_left:
            out[f"{sid}:name"] = _item(labels=[_label(x - 2.4 * k, y + ch / 2 + 1.3 * k, self.name, 2.6 * k, self.lead * k, align="end")])
        if self.kind == "array" and n:
            out[f"{sid}:frame"] = _item(
                [_box(x, y, cw * n, ch)] + [_line([x + i * cw, y, x + i * cw, y + ch]) for i in range(1, n)])
        for i, text in enumerate(self.cells):
            self.spots[i] = (mid(i), y + ch / 2, cw / 2, ch / 2, 3.0 * k if self.kind == "array" else 0.0, False)
            if self.kind == "list":
                out[f"{sid}:node:{i}"] = _item([_box(x + i * (cw + gap), y, cw, ch)])
            self._cell_text(out, i, text, mid(i), y + ch / 2, 3.0 * k, cw * 0.8)
        if self.kind == "queue":
            length = cw * max(self.max_slots, 1)
            out[f"{sid}:frame"] = _item([_line([x, y, x + length, y]), _line([x, y + ch, x + length, y + ch])])
            for i in self.crossed:
                self._mark(out, f"out{i}", "done", mid(i), y + ch / 2, cw * 0.34, ch * 0.36)
        if self.kind == "list":
            links = state["links"].get(sid)
            # Once arrows move, a crossed off node is out of the list: none of them touch it.
            gone = {at for at, style in state["marks"].get(sid, {}).items() if style == "done"} if links is not None else set()
            for a, b in state["extra"].get(sid, []):
                self._arc(out, a, b, mid(a), mid(b), y - 0.4 * k, k)
            for a, b in links if links is not None else [(i, i + 1) for i in range(n - 1)]:
                if a in gone or b in gone:
                    continue
                if abs(a - b) == 1:
                    side = 1 if b > a else -1
                    x0, x1 = mid(a) + side * (cw / 2 + 0.4 * k), mid(b) - side * (cw / 2 + 0.4 * k)
                    out[f"{sid}:link:{a}:{b}"] = _item(_arrow(x0, y + ch / 2, x1, y + ch / 2, "ink" if b > a else "red", 1.1 * k))
                else:
                    self._arc(out, a, b, mid(a), mid(b), y - 0.4 * k, k)
        if self.kind == "array" and n:
            out[f"{sid}:index"] = _item(labels=[_label(mid(i), y + ch + 2.7 * k, str(i), 2.0 * k, cw * 0.6) for i in range(n)])
        for i, style in marks.items():
            self._mark(out, i, style, mid(i), y + ch / 2, cw * 0.45, ch * 0.44)
        base = y + ch + (3.4 * k if self.kind == "array" else 0.4 * k)
        for i, names in pointers.items():
            text, color = ",".join(names), state["colors"][names[0]]
            # A long name may spread under the next cells when no pointer stands there.
            near = min((abs(other - i) for other in pointers if other != i), default=2)
            room = (cw + gap) * (0.96 if near == 1 else 1.9)
            out[f"{sid}:ptr:{i}:{text}"] = _item(
                _arrow(mid(i), base + 4.2 * k, mid(i), base + 0.6 * k, color, 1.1 * k),
                [_label(mid(i), base + 7.4 * k, text, 2.4 * k, room, color)])

    def _arc(self, out: Board, a: int, b: int, x0: float, x1: float, foot: float, k: float) -> None:
        """One curve over the nodes it skips; enough points for the pen to round it."""
        points: list[float] = []
        for step in range(25):
            t = step / 24
            points += [x0 + (x1 - x0) * t, foot - 2.8 * k * math.sin(math.pi * t) ** 0.7]
        out[f"{self.sid}:link:{a}:{b}"] = _item(
            [_line(points, "red"), _arrow(points[-6], points[-5], points[-2], points[-1], "red", 1.1 * k)[1]])

    def foot(self, i: int, x: float, y: float, k: float) -> tuple[float, float, float]:
        """Middle, top and bottom of a list node, for a line that leaves the list."""
        cw = self.cell_w * k
        top = y + ((4.6 if self.name else 0) + (4.0 if self.uses_arcs else 0)) * k
        return x + i * (cw + 4.5 * k) + cw / 2, top, top + self.CELL_H * k

    def _draw_grid(self, out: Board, state: dict, x: float, y: float, k: float, marks: dict, pointers: dict) -> None:
        rows, cols, cw, ch, sid = len(self.cells), len(self.cells[0]), self.grid_w * k, 6.4 * k, self.sid
        if self.row_labels:
            x += self.row_w * k
        if self.col_labels:
            y += 3.8 * k
        labels = [_label(x + (c + 0.5) * cw, y - 1.0 * k, t, 2.0 * k, cw * 0.8) for c, t in enumerate(self.col_labels[:cols]) if t]
        labels += [_label(x - (self.row_w - 0.2) / 2 * k, y + (r + 0.5) * ch + 1.0 * k, t, 2.0 * k, (self.row_w - 1) * k) for r, t in enumerate(self.row_labels[:rows]) if t]
        out[f"{sid}:frame"] = _item(
            [_box(x, y, cols * cw, rows * ch)]
            + [_line([x, y + r * ch, x + cols * cw, y + r * ch]) for r in range(1, rows)]
            + [_line([x + c * cw, y, x + c * cw, y + rows * ch]) for c in range(1, cols)], labels)
        for r, row in enumerate(self.cells):
            for c, text in enumerate(row):
                self.spots[(r, c)] = (x + (c + 0.5) * cw, y + (r + 0.5) * ch, cw / 2, ch / 2, 0.0, False)
                self._cell_text(out, f"{r},{c}", text, x + (c + 0.5) * cw, y + (r + 0.5) * ch, 2.6 * k, cw * 0.8)
        for (r, c), style in marks.items():
            self._mark(out, f"{r},{c}", style, x + (c + 0.5) * cw, y + (r + 0.5) * ch, cw * 0.44, ch * 0.44)

    def _nodes(self, out: Board, state: dict, at: Callable[[int], tuple[float, float]], k: float, marks: dict) -> None:
        r = (3.4 if self.place else 3.2) * k
        # Edges a step picked turn green; one the graph did not have is added in red.
        picked = state["links"].get(self.sid, []) if self.kind == "graph" else []
        traced = state["trace"].get(self.sid, {})
        known = {(a, b) for a, b, _ in self.edges} | ({(b, a) for a, b, _ in self.edges} if not self.directed else set())
        added = [(a, b, "") for a, b in picked if (a, b) not in known]
        for a, b, weight in self.edges + added:
            if a in self.off or b in self.off:
                continue
            (ax, ay), (bx, by) = at(a), at(b)
            d = math.hypot(bx - ax, by - ay) or 1
            ux, uy = (bx - ax) / d, (by - ay) / d
            ra, rb = r, r
            if self.place:  # a wide node is left at its edge, not at the edge of a circle
                ra, rb = (1 / math.hypot(ux / (self._radius(i) * k), uy / r) for i in (a, b))
            ends = (ax + ux * ra, ay + uy * ra, bx - ux * (rb + 0.3 * k), by - uy * (rb + 0.3 * k))
            hot = (a, b) in picked or (not self.directed and (b, a) in picked)
            color = "red" if (a, b, weight) in added else "green" if hot else "ink"
            color = traced.get((a, b)) or (None if self.directed else traced.get((b, a))) or color
            strokes = _arrow(*ends, color, 1.2 * k) if self.directed else [_line(list(ends), color)]
            labels = []
            if weight:
                off, size = (2.0, 2.2) if self.place else (1.8, 1.9)
                labels.append(_label((ax + bx) / 2 - uy * off * k, (ay + by) / 2 + ux * off * k + 0.9 * k, weight, size * k, 5 * k, "blue"))
            out[f"{self.sid}:edge:{a}:{b}:{color}"] = _item(strokes, labels)
        for i, text in enumerate(self.cells):
            if text is None or i in self.off or self.pos[i][1] == -1.0 and self.kind == "tree":
                continue
            cx, cy = at(i)
            rx = self._radius(i) * k
            self.spots[i] = (cx, cy, rx, r, 0.0, True)
            out[f"{self.sid}:node:{i}:{rx:.1f}"] = _item([_ring(cx, cy, rx, r, "ink")])
            self._cell_text(out, i, self.text.get(i, text), cx, cy, 2.5 * k, rx * (1.7 if self.place else 1.45))
        for i, style in marks.items():
            if i not in self.spots:
                continue
            cx, cy = at(i)
            rx = self._radius(i) * k
            by = 0.8 if style == "done" else 1.24
            self._mark(out, i, style, cx, cy, rx + r * (by - 1), r * by)

    def _draw_tree(self, out: Board, state: dict, x: float, y: float, k: float, marks: dict, pointers: dict) -> None:
        step = (14.0 if self.uses_pointers else 8.5) * k

        def at(i: int) -> tuple[float, float]:
            return x + (self.pos[i][0] + 0.5) * step + (3 * k if self.uses_pointers else 0), y + 4 * k + self.pos[i][1] * 9.5 * k

        self._nodes(out, state, at, k, marks)
        for i, names in pointers.items():
            cx, cy = at(i)
            text = ",".join(names)
            out[f"{self.sid}:ptr:{i}:{text}"] = _item(labels=[
                _label(cx - 4.4 * k, cy + 1 * k, text, 2.2 * k, 6.2 * k, state["colors"][names[0]], "end")])

    def _draw_forest(self, out: Board, state: dict, x: float, y: float, k: float, marks: dict, pointers: dict) -> None:
        """Every node keeps its column and drops a level when its root is hung under
        another, so only what a union moved is drawn again. Arrows go up to the parent."""
        r = 3.2 * k

        def at(i: int) -> tuple[float, float]:
            return x + (i + 0.5) * 9.5 * k, y + (4 + self._depth(i) * 11.5) * k

        for i, text in enumerate(self.cells):
            (cx, cy), up = at(i), self.up[i]
            out[f"{self.sid}:node:{i}:{cy:.1f}"] = _item([_ring(cx, cy, r, r, "ink")], [_label(cx, cy + 1.25 * k, text, 2.5 * k, r * 1.45)])
            self.spots[i] = (cx, cy, r, r, 0.0, True)
            if up != i:
                px, py = at(up)
                d = math.hypot(px - cx, py - cy)
                ux, uy = (px - cx) / d * (r + 0.3 * k), (py - cy) / d * (r + 0.3 * k)
                color = state["trace"].get(self.sid, {}).get((i, up), "ink")
                out[f"{self.sid}:edge:{i}:{up}:{cy:.1f}:{color}"] = _item(_arrow(cx + ux, cy + uy, px - ux, py - uy, color, 1.2 * k))
            if i in marks:
                self._mark(out, f"{i}:{cy:.1f}", marks[i], cx, cy, r * 1.24, r * 1.24)

    def _draw_graph(self, out: Board, state: dict, x: float, y: float, k: float, marks: dict, pointers: dict) -> None:
        if self.place:
            x0, y0 = min(p[0] for p in self.pos), min(p[1] for p in self.pos)
            inset = max(3.4, 1.3 + self.widest * 1.04) * 1.12

            def spot(i: int) -> tuple[float, float]:
                return x + (self.pos[i][0] - x0 + inset) * k, y + (self.pos[i][1] - y0 + 4.2 + (3.6 if self.uses_pointers else 0)) * k

            self._nodes(out, state, spot, k, marks)
            low = (y0 + max(p[1] for p in self.pos)) / 2 + 0.1
            for i, names in pointers.items():
                if i in self.spots:
                    # Over the node, or under it in the lower half: the lines run in between.
                    cx, cy = spot(i)
                    text = ",".join(names)
                    out[f"{self.sid}:ptr:{i}:{text}"] = _item(labels=[
                        _label(cx, cy + (6.6 if self.pos[i][1] > low else -4.8) * k, text, 2.2 * k, 12 * k)])
            return
        pad = 3.75 + (6.0 if self.uses_pointers else 0)
        left, top = min(p[0] for p in self.pos), min(p[1] for p in self.pos)

        def at(i: int) -> tuple[float, float]:
            return x + (self.pos[i][0] - left + pad) * k, y + (self.pos[i][1] - top + pad) * k

        self._nodes(out, state, at, k, marks)
        for i, names in pointers.items():
            cx, cy = at(i)
            d = math.hypot(*self.pos[i]) or 1
            ux, uy = self.pos[i][0] / d, self.pos[i][1] / d
            text = ",".join(names)
            out[f"{self.sid}:ptr:{i}:{text}"] = _item(labels=[
                _label(cx + ux * 6.6 * k, cy + uy * 6.4 * k + 1.1 * k, text, 2.2 * k, 5 * k, state["colors"][names[0]])])

    def _draw_timeline(self, out: Board, state: dict, x: float, y: float, k: float, marks: dict, pointers: dict) -> None:
        """Intervals as bars over one axis, a lane each, so an overlap is something you see."""
        sid, (lo, hi), row = self.sid, self.span, 6.0 * k
        y += 3.6 * k if self.uses_cut else 0

        def across(t: float) -> float:
            return x + (2 + 54 * (min(max(t, lo), hi) - lo) / ((hi - lo) or 1)) * k

        foot = y + max(1, self.max_slots) * row + 0.6 * k
        out[f"{sid}:frame"] = _item(
            [_line([x, foot, x + 58 * k, foot])] + [_line([across(t), foot - 0.5 * k, across(t), foot + 0.5 * k]) for t in self.ticks],
            [_label(across(t), foot + 3.3 * k, _s(t, 5), 2.2 * k, 7 * k) for t in self.ticks])
        for i, (text, a, b) in enumerate(self.cells):
            if i in self.off:
                continue
            left, right, cy = across(a), max(across(b), across(a) + 0.8 * k), y + (i + 0.5) * row
            hw, hh = (right - left) / 2, 2.1 * k
            self.spots[i] = (left + hw, cy, hw, hh, 0.0, False)
            style = marks.get(i)
            color = MARK_COLORS[style] if style and style != "done" else "ink"
            room = len(text) * 2.0 * k
            inside = room <= hw * 2 - 1.5 * k
            beyond = right + 1.2 * k
            if not inside and beyond + room > 97:  # no room after the bar: write in front of it
                beyond = left - 0.6 * k - room
            label = _label(left + hw if inside else beyond, cy + 1.2 * k, text, 2.4 * k, hw * 1.9 if inside else 20 * k, color, "middle" if inside else "start")
            out[f"{sid}:node:{i}:{a}:{b}:{color}"] = _item([_box(left, cy - hh, hw * 2, hh * 2, color)], [label])
            if style == "done":
                self._mark(out, i, style, left + hw, cy, max(hw, 1.5 * k), hh * 1.3)
        cut = state["cuts"].get(sid)
        if cut:
            t, text = cut
            middle = min(across(t), x + 57 * k - _text_w(text, 2.4 * k) / 2)
            out[f"{sid}:cut:{t}:{text}"] = _item(
                [_line([across(t), y - 0.6 * k, across(t), foot], "red")], [_label(middle, y - 1.4 * k, text, 2.4 * k, 20 * k, "red")])

    def _draw_map(self, out: Board, state: dict, x: float, y: float, k: float, marks: dict, pointers: dict) -> None:
        sid, rh, w = self.sid, self.ROW_H * k, sum(self.map_w) * k
        kw, vw = (v * k for v in self.map_w)
        out[f"{sid}:frame"] = _item([_line([x, y + 0.4 * k, x + w, y + 0.4 * k]),
                                     _line([x + kw, y + 0.4 * k, x + kw, y + 0.4 * k + rh * max(1, self.max_slots)])])
        for key, value in self.cells.items():
            slot = state["slots"][sid].index(key)
            cy = y + 0.6 * k + (slot + 0.5) * rh
            out[f"{sid}:key:{key}"] = _item(labels=[_label(x + kw / 2, cy + 1.3 * k, key, 2.6 * k, kw * 8 / 11 if not self.main else kw * 0.88)])
            self._cell_text(out, key, value, x + kw + vw / 2, cy, 2.6 * k, vw * (0.75 if not self.main else 0.88))
            self.spots[key] = (x + w / 2, cy, w / 2, rh / 2, 0.0, False)
        for key, style in marks.items():
            slot = state["slots"][sid].index(key)
            self._mark(out, key, style, x + w * 0.5, y + 0.6 * k + (slot + 0.5) * rh, w * 0.49, rh * 0.48)

    def _draw_set(self, out: Board, state: dict, x: float, y: float, k: float, marks: dict, pointers: dict) -> None:
        sid, rh, cw = self.sid, self.ROW_H * k, 8.0 * k
        rows = math.ceil(max(1, self.max_slots) / 3)
        out[f"{sid}:frame"] = _item([_box(x, y, 24.0 * k, rows * rh + 1.2 * k)])
        for i, value in enumerate(self.cells):
            slot = state["slots"][sid].index(value)
            cx, cy = x + (slot % 3 + 0.5) * cw, y + 0.6 * k + (slot // 3 + 0.5) * rh
            self._cell_text(out, value, value, cx, cy, 2.6 * k, cw * 0.74)
            self.spots[i] = (cx, cy, cw / 2, rh / 2, 0.0, False)
            if i in marks:
                self._mark(out, value, marks[i], cx, cy, cw * 0.46, rh * 0.48)

    def _draw_stack(self, out: Board, state: dict, x: float, y: float, k: float, marks: dict, pointers: dict) -> None:
        sid, rh, w = self.sid, self.ROW_H * k, 11.0 * k
        bottom = y + max(1, self.max_slots) * rh + 0.6 * k
        out[f"{sid}:frame"] = _item([_line([x, y, x, bottom, x + w, bottom, x + w, y])])
        for i, value in enumerate(self.cells):
            cy = bottom - (i + 0.5) * rh
            self._cell_text(out, i, value, x + w / 2, cy, 2.6 * k, w * 0.74)
            self.spots[i] = (x + w / 2, cy, w / 2, rh / 2, 0.0, False)
            if i in marks:
                self._mark(out, i, marks[i], x + w / 2, cy, w * 0.44, rh * 0.47)


# ------------------------------------------------------------------- simulation


def _apply(step: dict[str, Any], structures: dict[str, Structure], state: dict[str, Any]) -> None:
    """Moves the board one step on. Anything that points at nothing is ignored."""

    def target(raw: dict[str, Any]) -> Optional[Structure]:
        on = raw.get("on")
        if on is None and len(structures) == 1:
            return next(iter(structures.values()))
        return structures.get(_s(on, 14))

    def touch(s: Structure) -> None:
        state["seen"].add(s.sid)

    def several(s: Structure, at: Any) -> list[Any]:
        """"at" may list several cells; on a grid one cell is itself a pair."""
        if s.kind == "grid":
            many = at if isinstance(at, list) and at and isinstance(at[0], list) else [at]
        else:
            many = at if isinstance(at, list) else [at]
        return [i for i in map(s.index, many) if i is not None]

    for raw in _dicts(step.get("set")):
        s = target(raw)
        if s is None:
            continue
        whole = raw.get("value")
        if raw.get("at") is None and isinstance(whole, list) and s.kind in ("stack", "queue", "set", "array", "list"):
            # The whole thing written out again, instead of a push or a pop.
            cells = [_s(v, 6) for v in whole if _s(v, 6)][:MAX_CELLS]
            if s.kind == "set":
                slots = state["slots"][s.sid]
                slots += [c for c in dict.fromkeys(cells) if c not in slots][:MAX_SLOTS - len(slots)]
                cells = [c for c in dict.fromkeys(cells) if c in slots]
            s.cells, s.crossed = cells, set()
            touch(s)
            continue
        if "at" not in raw:
            continue
        value = _s(raw.get("value"), s.value_max if s.kind == "map" else 6)
        if s.kind == "map":
            key = _s(raw["at"], s.key_max)
            if key and (key in s.cells or len(state["slots"][s.sid]) < MAX_SLOTS):
                s.cells[key] = value
                if key not in state["slots"][s.sid]:
                    state["slots"][s.sid].append(key)
                touch(s)
        elif (at := s.index(raw["at"])) is not None and s.kind != "set":
            if s.kind in ("graph", "tree", "timeline"):
                # Nothing written there means the node is gone; anything else brings it back.
                (s.off.add if raw.get("value") is None else s.off.discard)(at)
            if s.kind == "timeline":
                s.cells[at] = s._bar(raw.get("value")) or s.cells[at]
            elif s.kind == "graph":
                s.text[at] = value or s.text.get(at, s.cells[at])
            elif s.kind == "tree":
                s.cells[at] = value or s.cells[at]
            elif s.kind == "grid":
                s.cells[at[0]][at[1]] = value[:5]
            elif s.kind == "forest":
                s._hang(at, value[:5])
            else:
                s.cells[at] = value
            touch(s)

    for raw in _dicts(step.get("push")):
        s = target(raw)
        if s is not None and s.kind == "timeline":
            if (bar := s._bar(raw.get("value"))) and len(s.cells) < MAX_GRID:
                s.cells.append(bar)
                touch(s)
            continue
        value = _s(raw.get("value"), 6)
        if s is None or not value or s.kind not in ("stack", "queue", "set", "array", "list"):
            continue
        if s.kind == "set":
            if value not in s.cells and len(state["slots"][s.sid]) < MAX_SLOTS:
                s.cells.append(value)
                if value not in state["slots"][s.sid]:
                    state["slots"][s.sid].append(value)
        elif len(s.cells) < MAX_CELLS:
            s.cells.append(value)
        touch(s)

    for raw in _dicts(step.get("pop")):
        s = target(raw)
        if s is None or not s.cells:
            continue
        if s.kind == "queue":
            # A line of people: the ones who left are crossed out, nobody moves up.
            left = [i for i in range(len(s.cells)) if i not in s.crossed]
            if left:
                s.crossed.add(left[-1] if raw.get("end") == "back" else left[0])
        elif s.kind == "map":
            s.cells.pop(_s(raw.get("value", raw.get("at")), s.key_max), None)
        elif s.kind == "set":
            if _s(raw.get("value", raw.get("at")), 6) in s.cells:
                s.cells.remove(_s(raw.get("value", raw.get("at")), 6))
        elif s.kind in ("stack", "array"):
            s.cells.pop()
        touch(s)

    # "done" marks stay (visited cells); the others say where we are right now.
    for sid in state["marks"]:
        state["marks"][sid] = {at: st for at, st in state["marks"][sid].items() if st == "done"}
    for raw in _dicts(step.get("marks")):
        s = target(raw)
        if s is None:
            continue
        style = raw.get("style") if raw.get("style") in MARK_COLORS else "current"
        for at in several(s, raw.get("at")):
            state["marks"].setdefault(s.sid, {})[at] = style
            touch(s)

    for raw in _dicts(step.get("shade")):
        # The highlighter stays until a later step picks another colour, or "none". "line" underlines.
        s = target(raw)
        if s is None:
            continue
        shades = state["shades"].setdefault(s.sid, {})
        for at in several(s, raw["at"]) if "at" in raw else list(shades):
            shades.pop(at, None)
            if raw.get("style") != "none":
                shades[at] = "line" if raw.get("style") == "line" else MARK_COLORS.get(raw.get("style"), "blue")
                touch(s)

    state["trace"] = {}
    for raw in _dicts(step.get("trace")):
        # Edges this step looks at or walks along.
        s = target(raw)
        if s is None or s.kind not in ("graph", "tree", "forest"):
            continue
        for p in _list(raw.get("pairs")):
            a, b = (s.index(p[0]), s.index(p[1])) if isinstance(p, list) and len(p) == 2 else (None, None)
            if a is not None and b is not None:
                state["trace"].setdefault(s.sid, {})[(a, b)] = MARK_COLORS.get(raw.get("style"), "blue")

    state["arrows"] = []
    for raw in _dicts(step.get("arrows")):
        a = target(raw)
        b = structures.get(_s(raw.get("to_on"), 14)) if "to_on" in raw else a
        if a is None or b is None:
            continue
        i, j = a.index(raw.get("from")), b.index(raw.get("to"))
        if i is not None and j is not None and (a is not b or i != j):
            state["arrows"].append((a.sid, i, b.sid, j, _s(raw.get("label"), 8), MARK_COLORS.get(raw.get("style"), "blue")))
            a.uses_arrows |= a is b and a.kind in ("array", "queue", "list")

    state["cuts"] = {}
    for raw in _dicts(step.get("cut")):
        s, t = target(raw), _num(raw.get("at"), None)
        if s is not None and s.kind == "timeline" and t is not None:
            state["cuts"][s.sid] = (t, _s(raw.get("label"), 14))

    if isinstance(step.get("pointers"), (list, dict)):
        state["pointers"] = {}
        for raw in _dicts(step.get("pointers")):
            s, name = target(raw), _s(raw.get("name"), 6)
            if s is None or not name or s.kind not in ("array", "list", "queue", "tree", "graph", "grid"):
                continue
            i = _int(raw.get("at"))
            if s.kind == "array" and i in (-1, len(s.cells)):
                at: Any = i  # just off the end is a real place for a pointer
            else:
                at = s.index(raw.get("at"))
            if at is None:
                continue
            touch(s)
            if s.kind == "grid":
                state["marks"].setdefault(s.sid, {}).setdefault(at, "current")
                continue
            state["colors"].setdefault(name, POINTER_COLORS[len(state["colors"]) % 3])
            names = state["pointers"].setdefault(s.sid, {}).setdefault(at, [])
            if name not in names:
                names.append(name)

    state["windows"] = {}
    for raw in _dicts(step.get("window")):
        s = target(raw)
        if s is None or s.kind != "array":
            continue
        a, b = s.index(raw.get("from")), s.index(raw.get("to"))
        if a is not None and b is not None and a <= b:
            state["windows"][s.sid] = (a, b, _s(raw.get("label"), 14))
            touch(s)

    for raw in _dicts(step.get("links")):
        s = target(raw)
        if s is None or s.kind not in ("list", "graph"):
            continue
        pairs = [(s.index(p[0]), None if p[1] is None else s.index(p[1]), p[1] is None)
                 for p in _list(raw.get("pairs")) if isinstance(p, list) and len(p) == 2]
        if s.kind == "graph" or raw.get("extra") is True:
            # Edges a step picks in a graph, or a second arrow in a list (a random pointer): they add up.
            kept = state["links" if s.kind == "graph" else "extra"].setdefault(s.sid, [])
            kept += [(a, b) for a, b, _ in pairs if a is not None and b is not None and a != b and (a, b) not in kept]
            touch(s)
            continue
        # A node has one next. The plan names the ones that change; every other arrow stays.
        links = state["links"].get(s.sid)
        nexts = dict(links if links is not None else [(i, i + 1) for i in range(len(s.cells) - 1)])
        for a, b, cut in pairs:
            if a is None or a == b or (b is None and not cut):
                continue
            nexts.pop(a, None)
            if b is not None:
                nexts[a] = b
                if nexts.get(b) == a:
                    del nexts[b]
        state["links"][s.sid] = sorted(nexts.items())
        touch(s)

    for raw in _dicts(step.get("ties")):
        # Lines from the nodes of one list to the nodes of the list under it: which copy belongs to which.
        a, b = structures.get(_s(raw.get("on"), 14)), structures.get(_s(raw.get("to"), 14))
        if a is None or b is None or a.kind != "list" or b.kind != "list" or a is b:
            continue
        for i in range(min(len(a.cells), len(b.cells))):
            if (a.sid, b.sid, i) not in state["ties"]:
                state["ties"].append((a.sid, b.sid, i))
        touch(b)

    if isinstance(step.get("vars"), dict):
        for name, value in step["vars"].items():
            name = _s(name, 12)
            if name and (name in state["vars"] or len(state["vars"]) < MAX_VARS):
                state["vars"][name] = _s(value, 12)
    state["note"] = _s(step.get("note"), 52)
    if _s(step.get("answer"), 30):
        state["answer"] = _s(step.get("answer"), 30)


def _build(data: dict[str, Any]) -> dict[str, Structure]:
    out: dict[str, Structure] = {}
    for n, raw in enumerate(_dicts(data.get("structures"))):
        # Models also list pointers and variables here; those must not use up the room.
        if len(out) >= MAX_STRUCTURES:
            break
        kind = _s(raw.get("kind"), 20).lower()
        kind = KIND_ALIASES.get(kind, kind)
        if kind not in MAIN_KINDS + SIDE_KINDS:
            continue
        sid = _s(raw.get("id"), 14) or f"s{n}"
        s = Structure(sid, kind, raw)
        if kind in ("grid", "tree", "graph", "forest", "list", "timeline") and not s.cells:
            continue
        out[sid] = s
    return out


def _run(data: dict[str, Any], structures: dict[str, Structure], visit: Callable[[int, dict, dict[str, Any]], None]) -> None:
    state: dict[str, Any] = {
        "marks": {}, "pointers": {}, "windows": {}, "links": {}, "extra": {}, "ties": [], "shades": {}, "trace": {}, "arrows": [], "cuts": {}, "vars": {}, "colors": {}, "note": "", "answer": "",
        "slots": {sid: list(s.cells) for sid, s in structures.items() if s.kind in ("map", "set")},
        # The input is on the board from the start; an empty helper is drawn when first used.
        "seen": {sid for sid, s in structures.items() if not s.start_empty},
    }
    for i, step in enumerate(_dicts(data.get("steps"))[:MAX_STEPS]):
        _apply(step, structures, state)
        visit(i, step, state)


# ----------------------------------------------------------------------- layout


def _stack_up(group: list[Structure], x: float, y: float, w: float, h: float, most: float) -> dict[str, tuple[float, float, float]]:
    """One under the other, all at the same scale so writing sizes match."""
    rows: list[list[Structure]] = []
    for s in group:
        if s.beside and rows:
            rows[-1].append(s)
        else:
            rows.append([s])
    if not rows:
        return {}
    gap, aside = 2.6, 6.0
    sizes = [[s.size() for s in row] for row in rows]
    widths = [sum(sz[0] for sz in row) + aside * (len(row) - 1) for row in sizes]
    heights = [max(sz[1] for sz in row) for row in sizes]
    k = min(most, w / max(widths), (h - gap * (len(rows) - 1)) / sum(heights))
    spare = h - sum(heights) * k - gap * (len(rows) - 1)
    # Room left over goes above and between, a little, so the board is not top heavy.
    middle = any(s.main and (s.kind in CENTERED or s.name_left) for s in group)
    air = max(0.0, spare) / (len(rows) + 1)
    air = air if middle else min(5.0, air)
    spots, cy = {}, y + air
    for row, sz, rw, rh in zip(rows, sizes, widths, heights):
        cx = x + max(0.0, w - rw * k) / 2 if middle else x
        for s, (sw, sh) in zip(row, sz):
            # Names line up along the top; without names each drawing sits in the middle of the row.
            spots[s.sid] = (cx, cy if any(o.name for o in row) else cy + (rh - sh) * k / 2, k)
            cx += (sw + aside) * k
        cy += rh * k + gap + air
    return spots


def _between(a: Structure, i: Any, b: Structure, j: Any, text: str, color: str, fans: bool) -> Item:
    """An arrow from one cell to another: over the row, or straight across. Arrows that
    `fans` out of one cell carry their words at the far end, the others where they start."""
    (ax, ay, aw, ah, alow, around), (bx, by, bw, bh, blow, bround) = a.spots[i], b.spots[j]
    k = min(a.scale, b.scale)
    if a is b and a.kind in ("array", "queue", "list"):
        far, side = abs(i - j), 1 if j > i else -1
        x0, x1 = ax + side * aw * 0.2, bx - side * bw * max(-0.5, 0.92 - 0.24 * far)
        foot, rise = ay - ah - 0.4 * k, min(5.0, 1.7 + 0.7 * far) * k
        points: list[float] = []
        for step in range(25):
            t = step / 24
            points += [x0 + (x1 - x0) * t, foot - rise * math.sin(math.pi * t) ** 0.7]
        clear = max(aw * 0.42, _text_w(text, 1.9 * k) / 2 + 0.7 * k)
        end = x1 + side * clear if fans else x0 - side * clear
        labels = [_label(end, foot - 0.5 * k, text, 1.9 * k, aw * 1.3, color)] if text else []
        return _item([_line(points, color), _arrow(points[-6], points[-5], points[-2], points[-1], color, 1.1 * k)[1]], labels)
    if a is b and not around:  # inside one table: from beside the number to beside the number
        aw, ah, bw, bh, around, bround = aw * 0.62, ah * 0.58, bw * 0.62, bh * 0.58, True, True
    elif a is not b and by > ay:  # do not cross the index numbers under a row
        ay, ah = ay + alow / 2, ah + alow / 2
    elif a is not b:
        by, bh = by + blow / 2, bh + blow / 2
    x0, y0 = _trim(ax, ay, aw, ah, bx, by, around)
    x1, y1 = _trim(bx, by, bw + 0.3 * k, bh + 0.3 * k, ax, ay, bround)
    d = math.hypot(x1 - x0, y1 - y0) or 1
    labels = [_label((x0 + x1) / 2 + abs(y1 - y0) / d * 2.4 * k, (y0 + y1) / 2 + 0.8 * k, text, 2.0 * k, 12 * k, color, "start")] if text else []
    return _item(_arrow(x0, y0, x1, y1, color, 1.1 * k), labels)


# What the first run learns about a structure, so its room exists from the first step.
_NEEDS = ("max_slots", "uses_pointers", "uses_window", "uses_arcs", "uses_arrows", "uses_cut", "pad_left", "pad_right", "widest", "levels", "map_w", "lead")


def compile_board(data: Any) -> list[dict[str, Any]]:
    """The model's plan as drawable frames, or [] when there is nothing to draw."""
    if not isinstance(data, dict):
        return []
    # Pass 1: play every step to learn how much room each thing will ever need.
    structures = _build(data)
    if not structures or not _dicts(data.get("steps")):
        return []
    seen_vars: list[str] = []
    longest = {"var": 0}

    def measure(_i: int, _step: dict, state: dict[str, Any]) -> None:
        for sid, s in structures.items():
            s.note_slots()
            if sid in state["slots"]:
                s.max_slots = max(s.max_slots, len(state["slots"][sid]))
            s.uses_pointers |= bool(state["pointers"].get(sid))
            s.uses_window |= sid in state["windows"]
            s.uses_cut |= sid in state["cuts"]
            s.uses_arcs |= sid in state["extra"] or any(abs(a - b) > 1 for a, b in state["links"].get(sid, []))
            s.pad_left |= -1 in state["pointers"].get(sid, {})
            s.pad_right |= s.kind == "array" and any(at == len(s.cells) for at in state["pointers"].get(sid, {}))
        for name, value in state["vars"].items():
            if name not in seen_vars:
                seen_vars.append(name)
            longest["var"] = max(longest["var"], len(name) + 3 + len(value))

    _run(data, structures, measure)
    # Rows with their names in front start at the same place, so their cells line up.
    lead = max((_text_w(s.name, 2.6) + 2.4 for s in structures.values() if s.name_left), default=0.0)
    for s in structures.values():
        s.lead = lead if s.name_left else 0.0

    needs = {sid: {name: getattr(s, name) for name in _NEEDS} for sid, s in structures.items()}

    main = [s for s in structures.values() if s.main]
    side = [s for s in structures.values() if not s.main]
    if not main:
        main, side = side[:1], side[1:]
    has_side = bool(side or seen_vars)
    example = _s(data.get("example"), 60)
    top = 7.5 if example else 3.0

    # Pass 2: play it again on fresh copies and draw each step.
    structures = _build(data)
    for sid, s in structures.items():
        for name, value in needs[sid].items():
            setattr(s, name, value)
    main, side = [structures[s.sid] for s in main], [structures[s.sid] for s in side]
    spots = _stack_up(main, 4.0, top, 60.0 if has_side else 92.0, 49.0 - top, 1.8)
    var_size = min(3.0, 28.0 / (max(1, longest["var"]) * CHAR_W))
    var_row = 5.4
    side_top = top + 1 + len(seen_vars) * var_row
    side_spots = _stack_up(side, 69.0, side_top, 27.0, 49.0 - side_top, 1.1)
    spots.update(side_spots)

    boards: list[tuple[str, Board]] = []

    def draw(_i: int, step: dict, state: dict[str, Any]) -> None:
        board: Board = {}
        if example:
            board["example"] = _item(labels=[_label(4.0, 5.0, example, 2.4, 92.0, align="start")])
        for sid, s in structures.items():
            if sid in state["seen"]:
                board.update(s.draw(state, *spots[sid]))
        for a, b, i in state["ties"]:
            (x0, _, low), (x1, high, _) = structures[a].foot(i, *spots[a]), structures[b].foot(i, *spots[b])
            board[f"{b}:link:tie:{a}:{i}"] = _item([_line([x0, low + 0.5, x1, high - 0.5], "blue")])
        for a, i, b, j, text, color in state["arrows"]:
            if i in structures[a].spots and j in structures[b].spots:
                fans = sum(o[:2] == (a, i) for o in state["arrows"]) > 1
                board[f"{b}:arrow:{a}:{i}:{j}:{text}:{color}"] = _between(structures[a], i, structures[b], j, text, color, fans)
        for name, value in state["vars"].items():
            y = top + 3.4 + seen_vars.index(name) * var_row
            head = f"{name} ="
            hw = _text_w(head, var_size)
            board[f"var:{name}"] = _item(labels=[_label(69.0, y, head, var_size, hw, align="start")])
            board[f"var:{name}:{value}"] = _item(labels=[_label(69.0 + hw + var_size * 0.6, y, value, var_size, 28.0 - hw - var_size * 0.6, "red", "start")])
        if state["note"]:
            board[f"note:{state['note']}"] = _item(labels=[_label(4.0, 53.6, state["note"], 2.5, 92.0, "blue", "start")])
        if state["answer"]:
            text = state["answer"]
            width = min(80.0, _text_w(text, 2.8))
            board[f"answer:{text}"] = _item(
                [_line([4.0, 59.2, 4.0 + width, 59.0], "green")], [_label(4.0, 58.0, text, 2.8, 80.0, "green", "start")])
        boards.append((spoken(_s(step.get("say"), 400)), board))

    _run(data, structures, draw)
    return _to_frames(boards)


# What a hand draws first: the shape, then what goes in it, then the pointing.
_ORDER = ("example", "name", "frame", "node", "edge", "key", "cell", "link", "index", "shade", "window", "cut", "arrow", "mark", "ptr", "var", "note", "answer")


def _rank(key: str) -> int:
    parts = key.split(":")
    for part in (parts[0], parts[1] if len(parts) > 1 else ""):
        if part in _ORDER:
            return _ORDER.index(part)
    return 0


def _to_frames(boards: list[tuple[str, Board]]) -> list[dict[str, Any]]:
    frames: list[dict[str, Any]] = []
    live: dict[str, Item] = {}
    for fi, (say, board) in enumerate(boards):
        for key in [k for k in live if k not in board]:
            for part in live[key]["strokes"] + live[key]["labels"]:
                part["until"] = fi
            del live[key]
        frame: dict[str, Any] = {"say": say, "clear": False, "strokes": [], "labels": []}
        order = 0
        # Structures were added input first, so a stable sort keeps one whole
        # structure together before the next begins.
        groups: dict[str, int] = {}
        fresh = [k for k in board if k not in live]
        for key in fresh:
            groups.setdefault(key.split(":")[0], len(groups))
        late = {"window", "cut", "arrow", "mark", "ptr"}

        def place(key: str) -> tuple[int, int, int]:
            rank = _rank(key)
            return (1 if _ORDER[rank] in late or rank >= _ORDER.index("var") else 0, groups[key.split(":")[0]] if _ORDER[rank] not in late else 0, rank)

        for key in sorted(fresh, key=place):
            item = live[key] = board[key]
            for stroke in item["strokes"]:
                stroke["points"] = [round(min(max(v, 0.0), W if i % 2 == 0 else H), 2) for i, v in enumerate(stroke["points"])]
                stroke["o"], order = order, order + 1
                frame["strokes"].append(stroke)
            for label in item["labels"]:
                label.update(x=round(label["x"], 2), y=round(label["y"], 2), size=round(label["size"], 2), w=round(label["w"], 2))
                label["o"], order = order, order + 1
                frame["labels"].append(label)
        frames.append(frame)
    return frames


_SPOKEN = [(re.compile(p), r) for p, r in (
    (r"[`*]", ""),
    (r"\bO\(\s*n\s*(?:\^\s*2|\*\*\s*2|²)\s*\)", "O of n squared"),
    (r"\bO\(([^()]*(?:\([^()]*\))?[^()]*)\)", r"O of \1"),
    (r"(?:-\s*∞|-\s*inf\b)", "negative infinity"),
    (r"∞", "infinity"),
    (r"(\w)\[(\w+)\]", r"\1 at \2"),
    (r"\s*(?:<=|≤)\s*", " is at most "),
    (r"\s*(?:>=|≥)\s*", " is at least "),
    (r"\s*(?:!=|≠)\s*", " is not "),
    (r"\s*(?:->|→|⟶|=>)\s*", ", then "),
    (r"\s*==?\s*", " is "),
    (r"\s*<\s*", " is less than "),
    (r"\s*>\s*", " is greater than "),
    (r"[\[\]{}]", ""),
    (r"(?<=\w)_(?=\w)", " "),
    (r"\s*[\u2013\u2014]\s*", ", "),
    (r"\s{2,}", " "),
)]


def spoken(text: str) -> str:
    """A line as it is said: the voice reads symbols badly and captions look like code."""
    for pattern, words in _SPOKEN:
        text = pattern.sub(words, text)
    return text.strip()


def join_boards(parts: list[list[dict[str, Any]]]) -> list[dict[str, Any]]:
    """Several boards in one video: each one after the first starts on a clean board."""
    out: list[dict[str, Any]] = []
    for part in parts:
        base = len(out)
        for i, frame in enumerate(part):
            for piece in frame["strokes"] + frame["labels"]:
                if "until" in piece:
                    piece["until"] += base
            frame["clear"] = base > 0 and i == 0
            out.append(frame)
    return out


def board_prompt(title: str, statement: str, approach: str, code: str) -> str:
    return f"""You are Kojo, a coding-interview coach at a whiteboard, working through one small example by hand before you code it, the way NeetCode does. You have already explained the problem and the idea; now you show it happening.

PROBLEM: {(title or "this problem").strip()[:300]}
STATEMENT:
{(statement or "").strip()[:6000]}

THE APPROACH YOU ARE ABOUT TO CODE: {approach.strip()[:1500]}
```python
{code.strip()[:4000]}
```

Plan the whiteboard. You decide WHAT is on the board at each step; the board decides where it goes. Never send coordinates.

Return a JSON object ONLY (no prose, no code fences):
{{"example": "nums = [2, 7, 11], target = 9",
 "structures": [
   {{"id": "nums", "kind": "array", "values": [2, 7, 11]}},
   {{"id": "seen", "kind": "map", "values": {{}}}}
 ],
 "steps": [
   {{"say": "Let's start at the 2. To get to 9 we'd need a 7, and we haven't seen one yet.", "pointers": [{{"name": "i", "on": "nums", "at": 0}}], "vars": {{"need": 7}}, "note": "7 not in seen"}},
   {{"say": "But a 7 might show up later, and it'll be looking for this 2. So we write down where it is.", "set": [{{"on": "seen", "at": "2", "value": 0}}]}},
   {{"say": "And here's the 7. It needs a 2, and look, we already have one at index 0. That's our pair, and we never had to look back.", "pointers": [{{"name": "i", "on": "nums", "at": 1}}], "vars": {{"need": 2}}, "marks": [{{"on": "seen", "at": "2", "style": "good"}}], "answer": "return [0, 1]"}}
 ]}}

That JSON is Two Sum, only to show the format. Use a small example of THIS problem (one from the statement when it is short enough), with its own names and values.

Structures (1 to 3, only what the algorithm really uses, and only these kinds; pointers and single values are NOT structures):
- "array": values, for arrays, strings and 1D dp. At most 8 cells, each at most 5 characters.
- "grid": rows as a list of lists, at most 6 by 7. Optional "row_labels" and "col_labels".
- "tree": level order with null, as LeetCode writes it, at most 9 nodes. Cells are addressed by index in that list.
- "graph": "nodes": ["A", "B"], "edges": [["A", "B"]] (a third item is a weight), optional "directed": true. At most 7 nodes, addressed by id.
- "list": a linked list, its node values in order. Never empty: nodes cannot be added later. If the code reverses the list before it scans, plan the reversed list alone, in its reversed order.
- "stack", "queue", "set": values, usually [] at the start. "map": an object, usually {{}} at the start.

Each step may have (leave out what does not change):
- "say": what Kojo says out loud while drawing this, 1 to 3 sentences. Required. Say why the move happens: what we compare, what that tells us, what we do about it. Talk to a friend with "we" and contractions, vary how lines open, and link each line to the one before. No symbols, arrows, brackets or underscores; say "8 is bigger than 3". Never "Move to node 3. Since 3 < 8, remove it."; rather "Next is the 3. There's an 8 sitting to its right, so the 3 can't stay."
- "pointers": ALL pointers on the board after this step. Leaving the key out keeps them where they are.
- "marks": circles for this step only, {{"on", "at", "style"}} with style "current", "good" or "bad"; or "done" to cross a cell off for the rest of the video (visited). "at" is an index, [row, col] in a grid, a key in a map, or a list of those.
- "window": {{"on", "from", "to", "label"}}, a bracket over part of an array.
- "set": write a value into a cell, or add or change a map entry. "push": {{"on", "value"}} and "pop": {{"on"}} for a stack or queue, in the step where "say" adds or removes something, {{"on", "value"}} for a set or map.
- "links": {{"on", "pairs": [[0, 2], [3, null]]}}, only the arrows of a linked list that change: node 0 now points to node 2, node 3 to nothing.
- "vars": running values such as {{"count": 1}}. A value stays until you change it. Do not repeat a pointer here.
- "note": the one short thought you would write at the bottom, under 40 characters. It is rubbed out on the next step.
- "answer": the result, on the last step only.

Rules:
- 4 to {MAX_STEPS} steps. Pick an example small enough to finish, and one that shows the interesting case.
- Trace the code, not the description: draw the structures the code really uses, and when the two disagree the code wins. Trace it honestly: every index, value and answer must be exactly what the code above produces on this example. Check each step before you write it. With an example from the statement, the answer is the output the statement gives for it.
- The first step introduces the example. Each later step changes one or two things, and "say" talks about exactly what changes on the board.
- The pointer stands on the cell you are talking about. When "say" moves to another cell, move the pointer in the same step.
- Show what "say" does. Removing a linked list node means "links" that skip it and a "done" mark on it.
- Skip steps that repeat the same idea. Finish with the answer.
Return only the JSON object."""
