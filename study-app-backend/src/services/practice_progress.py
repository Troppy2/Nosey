"""Practice scratch pad progress on article lesson modules.

A lesson's [[scratchpad]] markers (see utils/lesson_blocks.py) are practice
problems. Each one is "open" until the student either finishes it (ink or a
typed answer on the pad, then Done) or gives up; both are final and both unlock the module quiz.
Pure functions over the module row: no LLM, no shared state.
"""
from __future__ import annotations

import json
from typing import Any, Optional

from src.models.learning_module import LearningModule
from src.utils.lesson_blocks import count_scratchpads

OPEN = "open"
DONE = "done"
GAVE_UP = "gave_up"
RESOLVED = (DONE, GAVE_UP)

# Same bar as MIN_INK_BBOX_AREA in study-app-frontend/src/components/ScratchPad.tsx:
# ink whose bounding box is smaller than this is a stray tap, not work.
MIN_INK_BBOX_AREA = 400


def practice_progress(module: LearningModule) -> list[dict[str, Any]]:
    """One entry per marker in the lesson, padded/trimmed from what is stored."""
    total = count_scratchpads(module.lesson_content)
    try:
        raw = json.loads(module.practice_progress or "[]")
    except ValueError:
        raw = []
    out: list[dict[str, Any]] = []
    for i in range(total):
        item = raw[i] if isinstance(raw, list) and i < len(raw) and isinstance(raw[i], dict) else {}
        status = item.get("status")
        strokes = item.get("strokes")
        typed = item.get("typed")
        out.append(
            {
                "status": status if status in RESOLVED else OPEN,
                "strokes": strokes if isinstance(strokes, str) else None,
                # Typed answer or code from a [[scratchpad:text]] / [[scratchpad:code]] pad.
                "typed": typed if isinstance(typed, str) else None,
            }
        )
    return out


def unresolved(progress: list[dict[str, Any]]) -> int:
    return sum(1 for p in progress if p["status"] not in RESOLVED)


def summary(progress: list[dict[str, Any]]) -> dict[str, int]:
    return {
        "total": len(progress),
        "done": sum(1 for p in progress if p["status"] == DONE),
        "gave_up": sum(1 for p in progress if p["status"] == GAVE_UP),
    }


# Mirror of decodePoints in study-app-frontend/src/lib/inkCodec.ts (save
# format version 2): zigzag varints in a 64-letter alphabet, tenths of a unit,
# first point absolute and the rest as deltas.
_INK_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
_INK_INDEX = {ch: i for i, ch in enumerate(_INK_ALPHABET)}
_MAX_VARINT_MUL = 32**7


def _decode_points(d: str) -> Optional[list[float]]:
    values: list[int] = []
    n, mul, open_ = 0, 1, False
    for ch in d:
        k = _INK_INDEX.get(ch)
        if k is None:
            return None
        if k >= 32:
            # Real values fit in 4 letters; a long run would only build a huge
            # integer (quadratic CPU on a crafted 200k-char string).
            if mul >= _MAX_VARINT_MUL:
                return None
            n += (k - 32) * mul
            mul *= 32
            open_ = True
        else:
            n += k * mul
            values.append(n // 2 if n % 2 == 0 else -(n + 1) // 2)
            n, mul, open_ = 0, 1, False
    if open_ or len(values) % 2:
        return None
    points: list[float] = []
    x = y = 0
    for i in range(0, len(values), 2):
        x += values[i]
        y += values[i + 1]
        points += [x / 10, y / 10]
    return points


def has_ink(strokes_json: Optional[str]) -> bool:
    """Server-side twin of isScratchPadEmpty: real (non-highlighter) ink, big enough."""
    if not strokes_json:
        return False
    try:
        data = json.loads(strokes_json)
    except ValueError:
        return False
    strokes = data.get("strokes") if isinstance(data, dict) else None
    if not isinstance(strokes, list):
        return False
    xs: list[float] = []
    ys: list[float] = []
    for stroke in strokes:
        if not isinstance(stroke, dict) or stroke.get("h"):
            continue
        points = stroke.get("points")
        if points is None and isinstance(stroke.get("d"), str):
            points = _decode_points(stroke["d"])
        if not isinstance(points, list):
            continue
        for i in range(0, len(points) - 1, 2):
            x, y = points[i], points[i + 1]
            if isinstance(x, (int, float)) and isinstance(y, (int, float)):
                xs.append(float(x))
                ys.append(float(y))
    if not xs:
        return False
    return (max(xs) - min(xs)) * (max(ys) - min(ys)) >= MIN_INK_BBOX_AREA


# A typed answer shorter than this (after trimming) is not work: "x", "ok".
MIN_TYPED_CHARS = 3


def has_typed(typed: Optional[str]) -> bool:
    return bool(typed) and len(typed.strip()) >= MIN_TYPED_CHARS


def has_work(item: dict[str, Any]) -> bool:
    """Done needs real ink or a typed answer."""
    return has_ink(item.get("strokes")) or has_typed(item.get("typed"))
