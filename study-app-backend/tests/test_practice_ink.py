"""has_ink reads both scratch pad save formats (v1 point arrays, v2 packed)."""
import json

from src.services.practice_progress import _decode_points, has_ink

_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"


def _encode(points: list[float]) -> str:
    # Same as encodePoints in study-app-frontend/src/lib/inkCodec.ts.
    out: list[str] = []
    px = py = 0
    for i in range(0, len(points) - 1, 2):
        x, y = round(points[i] * 10), round(points[i + 1] * 10)
        for value in (x - px, y - py):
            n = value * 2 if value >= 0 else -value * 2 - 1
            while n >= 32:
                out.append(_ALPHABET[32 + n % 32])
                n //= 32
            out.append(_ALPHABET[n])
        px, py = x, y
    return "".join(out)


def test_decode_round_trips_negative_and_large_values():
    points = [0.0, 0.0, 512.3, -40.1, -3.0, 999.9, 12.5, 12.5]
    assert _decode_points(_encode(points)) == points


def test_decode_rejects_bad_strings():
    assert _decode_points("!!") is None
    assert _decode_points("g") is None  # an open continuation letter


def test_has_ink_reads_v2():
    big = {"version": 2, "strokes": [{"d": _encode([10, 10, 200, 150])}]}
    dot = {"version": 2, "strokes": [{"d": _encode([10, 10, 12, 11])}]}
    highlight = {"version": 2, "strokes": [{"d": _encode([10, 10, 200, 150]), "h": 1}]}
    assert has_ink(json.dumps(big))
    assert not has_ink(json.dumps(dot))
    assert not has_ink(json.dumps(highlight))


def test_has_ink_still_reads_v1():
    assert has_ink(json.dumps({"version": 1, "strokes": [{"points": [10, 10, 200, 150]}]}))


def test_decode_rejects_overlong_varints():
    assert _decode_points("g" * 200_000 + "A") is None
