"""Tower Defense rules: pure functions, unit tested (tests/test_tower_defense_rules.py).
No database here; service.py feeds them rows."""
from __future__ import annotations

from typing import Iterable, Mapping, Optional, Sequence

from src.services.tower_defense import registry as reg


# ── XP ────────────────────────────────────────────────────────────────────────


def boss_waves(waves_cleared: int) -> int:
    """A boss comes every BOSS_EVERY waves, so this many boss waves were cleared."""
    return max(0, int(waves_cleared)) // reg.BOSS_EVERY


def run_xp(waves_cleared: int) -> int:
    """5 per wave, 15 for a boss wave (preview section 14)."""
    waves = max(0, int(waves_cleared))
    bosses = boss_waves(waves)
    return (waves - bosses) * reg.XP_PER_WAVE + bosses * reg.XP_PER_BOSS_WAVE


def capped_xp(earned: int, paid_today: int, cap: int = reg.XP_DAILY_CAP) -> int:
    """What is left of today's tower defense XP cap, at most `earned`."""
    return max(0, min(int(earned), cap - max(0, int(paid_today))))


# ── Unlocks ───────────────────────────────────────────────────────────────────


def boards_unlocked(best_waves: Mapping[str, int]) -> list[str]:
    """Board keys open to a player whose best wave per board is `best_waves`.
    A board opens on the best wave over every board."""
    top = max(best_waves.values(), default=0)
    return [b.key for b in reg.BOARDS if top >= b.unlock_wave]


def towers_unlocked(best_wave: int) -> list[str]:
    """Tower keys open on a board with this best wave."""
    return [t.key for t in reg.TOWERS if best_wave >= t.unlock_wave]


def stat_values(counters: Mapping[str, int], best_waves: Mapping[str, int]) -> dict[str, int]:
    out = {stat: int(counters.get(stat, 0) or 0) for stat in reg.STATS}
    out[reg.STAT_BEST_WAVE] = max(best_waves.values(), default=0)
    return out


def cosmetics_earned(stats: Mapping[str, int]) -> list[str]:
    return [c.key for c in reg.COSMETICS if stats.get(c.milestone.stat, 0) >= c.milestone.n]


def new_keys(before: Iterable[str], after: Iterable[str]) -> list[str]:
    seen = set(before)
    return [k for k in after if k not in seen]


# ── Equipment ─────────────────────────────────────────────────────────────────


def check_equipment(wanted: Mapping[str, Optional[str]], owned: Iterable[str]) -> dict[str, Optional[str]]:
    """Validate one cosmetic per slot. Raises ValueError with a user-facing reason."""
    owned_set = set(owned)
    out: dict[str, Optional[str]] = {}
    for slot in reg.SLOTS:
        key = wanted.get(slot) or None
        if key is not None:
            item = reg.cosmetic(key)
            if item is None:
                raise ValueError(f"Unknown cosmetic: {key}.")
            if item.slot != slot:
                raise ValueError(f"{item.name} goes in the {item.slot} slot.")
            if key not in owned_set:
                raise ValueError(f"{item.name} is not earned yet.")
        out[slot] = key
    return out


# ── Drawn characters ──────────────────────────────────────────────────────────


def check_pixels(rows: Sequence[str]) -> str:
    """CHAR_ROWS rows of CHAR_COLS palette characters, not all empty. Returns the
    stored form (rows joined by newlines). Raises ValueError."""
    if len(rows) != reg.CHAR_ROWS:
        raise ValueError(f"A character is {reg.CHAR_ROWS} rows tall.")
    for row in rows:
        if len(row) != reg.CHAR_COLS:
            raise ValueError(f"A character is {reg.CHAR_COLS} pixels wide.")
        if any(ch not in reg.CHAR_PALETTE for ch in row):
            raise ValueError("Use colors from the game palette.")
    if all(ch == "." for row in rows for ch in row):
        raise ValueError("Draw something first.")
    return "\n".join(rows)


def check_pins(pins: Mapping[str, Sequence[int]]) -> dict[str, list[int]]:
    out: dict[str, list[int]] = {}
    for name in reg.PINS:
        point = pins.get(name)
        if point is None or len(point) != 2:
            raise ValueError(f"Place the {name} pin.")
        x, y = int(point[0]), int(point[1])
        if not (reg.PIN_X[0] <= x <= reg.PIN_X[1] and reg.PIN_Y[0] <= y <= reg.PIN_Y[1]):
            raise ValueError(f"The {name} pin is off the canvas.")
        out[name] = [x, y]
    return out


def check_name(name: str) -> str:
    clean = " ".join((name or "").split())
    if not clean:
        raise ValueError("Give your character a name.")
    if len(clean) > reg.NAME_MAX:
        raise ValueError(f"Names are at most {reg.NAME_MAX} characters.")
    return clean
