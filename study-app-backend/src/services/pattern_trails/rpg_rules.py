"""Pattern Trails RPG rules (spec-pattern-trails-rpg.md sections 2 and 4). Pure: no DB,
no clock reads, no randomness of its own (callers pass `rng`). The server decides
hearts, rounds, XP and drops with these; the client only shows the result.

Numbers are the spec's proposed defaults, tuned after beta by editing the constants.
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from typing import Iterable, Mapping, Optional, Sequence

from src.services.pattern_trails import rpg_items
from src.services.pattern_trails.rpg_items import Item, Unlock

DIFFICULTIES = ("Easy", "Medium", "Hard")
DEFAULT_ROUNDS = ("Easy", "Easy", "Medium", "Medium", "Hard")

# ── Time ──────────────────────────────────────────────────────────────────────

TIME_LIMITS_S = {"Easy": 15 * 60, "Medium": 25 * 60, "Hard": 40 * 60}
BOSS_TIME_BONUS = 0.25

# ── XP ────────────────────────────────────────────────────────────────────────

BASE_XP = {"Easy": 10, "Medium": 20, "Hard": 40}
BOSS_XP_MULTIPLIER = 2
DEFEAT_BONUS_XP = 25  # path enemy defeated; a boss pays BOSS_XP_MULTIPLIER times this
FIRST_TRY_BONUS = 0.25
WRITEUP_BONUS = 0.5
REMATCH_FRACTION = 0.25
SPEED_FAST_BELOW = 0.8  # share of the limit: under it pays 100%
SPEED_IN_TIME = 0.75  # 0.8 to 1.0 of the limit
SPEED_OVER = 0.5  # over the limit (still a win)
LEVEL_STEP_XP = 50

# ── Hearts and helpers ────────────────────────────────────────────────────────

HEARTS = 3
HELPER_EVERY = 3  # one helper per this many rounds won
HELPER_CAP = 3

EFFECT_TYPES = frozenset(
    {
        "extra_time",  # minutes added to the running round (helper)
        "shield_next_wrong",  # the next wrong Submit costs no heart (helper)
        "skip_rematch_wait",  # a waiting rematch is due now (helper)
        "drop_multiplier",  # helper drops x value (straw hat)
        "cap_bonus",  # helper cap + value (straw hat)
        "extra_heart",  # hearts per fight + value (character)
        "clock_bonus",  # round time x (1 + value) (character)
        "xp_boost",  # round XP x (1 + value) (character)
        "drop_every",  # a helper every `value` rounds won instead of HELPER_EVERY (character)
    }
)
CHARACTER_EFFECTS = frozenset({"extra_heart", "clock_bonus", "xp_boost", "drop_every"})


def normalize_difficulty(value: Optional[str]) -> str:
    text = (value or "").strip().capitalize()
    return text if text in DIFFICULTIES else "Medium"


# ── Effects ───────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class Effects:
    """What the active character and equipped cosmetics change in a fight."""

    extra_hearts: int = 0
    clock_bonus: float = 0.0
    xp_boost: float = 0.0
    drop_every: Optional[int] = None
    drop_multiplier: int = 1
    cap_bonus: int = 0


def active_effects(character: Optional[Item], equipped: Iterable[Item], *, boss: bool) -> Effects:
    """Character bonuses are off on boss fights (user, 2026-11-28); cosmetic powers
    (the straw hat) always apply. When the hat doubles drops, a character's faster
    drop rate does not stack: the hat wins."""
    extra_hearts = 0
    clock_bonus = xp_boost = 0.0
    drop_every: Optional[int] = None
    drop_multiplier = 1
    cap_bonus = 0
    sources: list[tuple[Item, bool]] = [(item, False) for item in equipped]
    if character is not None:
        sources.append((character, True))
    for item, is_character in sources:
        for effect in item.effects:
            if is_character and boss and effect.type in CHARACTER_EFFECTS:
                continue
            if effect.type == "extra_heart":
                extra_hearts += int(effect.value)
            elif effect.type == "clock_bonus":
                clock_bonus += float(effect.value)
            elif effect.type == "xp_boost":
                xp_boost += float(effect.value)
            elif effect.type == "drop_every":
                every = max(1, int(effect.value))
                drop_every = every if drop_every is None else min(drop_every, every)
            elif effect.type == "drop_multiplier":
                drop_multiplier = max(drop_multiplier, int(effect.value))
            elif effect.type == "cap_bonus":
                cap_bonus += int(effect.value)
    if drop_multiplier > 1:
        drop_every = None
    return Effects(extra_hearts, clock_bonus, xp_boost, drop_every, drop_multiplier, cap_bonus)


def max_hearts(effects: Effects) -> int:
    return HEARTS + effects.extra_hearts


def helper_cap(effects: Effects) -> int:
    return HELPER_CAP + effects.cap_bonus


def extra_time_s(item: Item) -> int:
    for effect in item.effects:
        if effect.type == "extra_time":
            return int(effect.value * 60)
    return 0


# ── Time and XP ───────────────────────────────────────────────────────────────


def time_limit_s(difficulty: Optional[str], override_s: Optional[int] = None, *, boss: bool = False,
                 clock_bonus: float = 0.0) -> int:
    base = int(override_s) if override_s and override_s > 0 else TIME_LIMITS_S[normalize_difficulty(difficulty)]
    factor = (1 + BOSS_TIME_BONUS if boss else 1.0) * (1 + max(0.0, clock_bonus))
    return int(round(base * factor))


def speed_factor(seconds: int, limit_s: int) -> float:
    if limit_s <= 0 or seconds <= SPEED_FAST_BELOW * limit_s:
        return 1.0
    if seconds <= limit_s:
        return SPEED_IN_TIME
    return SPEED_OVER


def over_time(seconds: int, limit_s: int) -> bool:
    return seconds > limit_s


def _xp(value: float) -> int:
    """XP rounds half up (12.5 pays 13), never Python's round-half-to-even."""
    return int(math.floor(value + 0.5))


def base_xp(difficulty: Optional[str], *, boss: bool = False) -> int:
    return BASE_XP[normalize_difficulty(difficulty)] * (BOSS_XP_MULTIPLIER if boss else 1)


def round_xp(difficulty: Optional[str], seconds: int, limit_s: int, *, first_try: bool, boss: bool = False,
             xp_boost: float = 0.0) -> int:
    """XP for a round won: base (x2 on a boss) x speed, +25% on the first Submit,
    then the character's XP boost."""
    xp = base_xp(difficulty, boss=boss) * speed_factor(seconds, limit_s)
    if first_try:
        xp *= 1 + FIRST_TRY_BONUS
    return _xp(xp * (1 + max(0.0, xp_boost)))


def rematch_xp(difficulty: Optional[str]) -> int:
    return _xp(base_xp(difficulty) * REMATCH_FRACTION)


def writeup_xp(difficulty: Optional[str], *, boss: bool = False) -> int:
    return _xp(base_xp(difficulty, boss=boss) * WRITEUP_BONUS)


def defeat_xp(*, boss: bool = False) -> int:
    return DEFEAT_BONUS_XP * (BOSS_XP_MULTIPLIER if boss else 1)


# ── Levels ────────────────────────────────────────────────────────────────────


def xp_to_reach(level: int) -> int:
    """Total XP that reaches `level`. Level 1 is 0; then 50, 150, 300, ...
    (XP for level n -> n+1 = 50 * n * (n + 1) / 2 in total)."""
    n = max(0, level - 1)
    return LEVEL_STEP_XP * n * (n + 1) // 2


def level_for(xp: int) -> int:
    xp = max(0, int(xp))
    # Solve 50 * n * (n + 1) / 2 <= xp for the largest n, then level = n + 1.
    n = (math.isqrt(1 + 8 * (xp // LEVEL_STEP_XP)) - 1) // 2
    while xp_to_reach(n + 2) <= xp:
        n += 1
    while n > 0 and xp_to_reach(n + 1) > xp:
        n -= 1
    return n + 1


@dataclass(frozen=True)
class LevelInfo:
    level: int
    xp: int
    level_start_xp: int
    next_level_xp: int


def level_info(xp: int) -> LevelInfo:
    level = level_for(xp)
    return LevelInfo(level, max(0, int(xp)), xp_to_reach(level), xp_to_reach(level + 1))


# ── Rounds ────────────────────────────────────────────────────────────────────


def round_plan(raw: Optional[Sequence[str]]) -> tuple[str, ...]:
    plan = tuple(normalize_difficulty(d) for d in (raw or ()))
    return plan or DEFAULT_ROUNDS


def next_round_problem(
    pool: Mapping[str, Sequence[str]],
    plan: Sequence[str],
    round_index: int,
    *,
    won_in_fight: Iterable[str],
    seen: Iterable[str],
    exclude: Iterable[str] = (),
    rng: random.Random,
) -> Optional[str]:
    """One problem of the round's difficulty: never one already won in this fight or
    excluded (the problem a retreat just left), unseen ones first. None = the pool is
    used up for this round, so Kojo tops it up."""
    if not 0 <= round_index < len(plan):
        return None
    won, seen_set, skip = set(won_in_fight), set(seen), set(exclude)
    candidates = [slug for slug in pool.get(plan[round_index], ()) if slug not in won and slug not in skip]
    if not candidates:
        return None
    unseen = [slug for slug in candidates if slug not in seen_set]
    return rng.choice(sorted(unseen or candidates))


def unseen_left(pool: Mapping[str, Sequence[str]], difficulty: str, *, seen: Iterable[str],
                won_in_fight: Iterable[str]) -> int:
    seen_set, won = set(seen), set(won_in_fight)
    return sum(1 for slug in pool.get(difficulty, ()) if slug not in seen_set and slug not in won)


PREFETCH_WHEN_UNSEEN = 2


def should_prefetch(pool: Mapping[str, Sequence[str]], plan: Sequence[str], round_index: int, *,
                    seen: Iterable[str], won_in_fight: Iterable[str]) -> bool:
    """Ask Kojo for a spare problem early once two or fewer unseen problems remain
    across the rounds still ahead, so a round never waits on Kojo. Counted over the
    whole rest of the fight, so a fresh fight with a full pool spends no Kojo call."""
    ahead = set(plan[round_index:])
    seen_list, won_list = list(seen), list(won_in_fight)
    left = sum(unseen_left(pool, difficulty, seen=seen_list, won_in_fight=won_list) for difficulty in ahead)
    return bool(ahead) and left <= PREFETCH_WHEN_UNSEEN


def damage_share(cases_passed: int, cases_total: int) -> float:
    """A Submit's hit on the round's slice of HP: the share of cases passed."""
    if cases_total <= 0:
        return 0.0
    return max(0.0, min(1.0, cases_passed / cases_total))


@dataclass(frozen=True)
class WrongSubmit:
    hearts: int
    shield: bool
    shield_used: bool
    retreat: bool


def wrong_submit(hearts: int, shield: bool) -> WrongSubmit:
    """A wrong Submit costs one heart unless Second chance is up. At 0 Kojo retreats."""
    if shield:
        return WrongSubmit(hearts, False, True, False)
    left = max(0, hearts - 1)
    return WrongSubmit(left, False, False, left == 0)


# ── Helper drops ──────────────────────────────────────────────────────────────


@dataclass
class DropState:
    rounds_since_drop: int
    rotation: int
    drops: dict[str, int] = field(default_factory=dict)


def round_drop(rounds_since_drop: int, rotation: int, effects: Effects, *, refight: bool,
               keys: Optional[Sequence[str]] = None) -> DropState:
    """After a path round won: one helper per HELPER_EVERY rounds (or the character's
    rate), rotating type, times the hat's multiplier. Re-fights drop nothing."""
    keys = list(keys if keys is not None else rpg_items.helper_keys())
    if refight or not keys:
        return DropState(rounds_since_drop, rotation)
    every = effects.drop_every or HELPER_EVERY
    count = rounds_since_drop + 1
    if count < every:
        return DropState(count, rotation)
    key = keys[rotation % len(keys)]
    return DropState(0, rotation + 1, {key: effects.drop_multiplier})


def boss_drop(effects: Effects, keys: Optional[Sequence[str]] = None) -> dict[str, int]:
    """A boss win: one of each helper (times the hat's multiplier)."""
    return {key: effects.drop_multiplier for key in (keys if keys is not None else rpg_items.helper_keys())}


def add_capped(inventory: Mapping[str, int], drops: Mapping[str, int], cap: int) -> dict[str, int]:
    """What each drop actually adds without passing the cap. Counts already over the
    cap (the hat was taken off) are kept, never cut."""
    added: dict[str, int] = {}
    for key, n in drops.items():
        have = inventory.get(key, 0)
        room = max(0, cap - have)
        if min(n, room) > 0:
            added[key] = min(n, room)
    return added


# ── Unlocks ───────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class PlayerStats:
    level: int
    rounds_won: int
    first_try_wins: int
    bosses_beaten: frozenset[str]


def first_try_rate(rounds_won: int, first_try_wins: int) -> float:
    return first_try_wins / rounds_won if rounds_won > 0 else 0.0


def unlock_met(unlock: Unlock, stats: PlayerStats) -> bool:
    if unlock.kind == "default":
        return True
    if unlock.kind == "level":
        return stats.level >= unlock.n
    if unlock.kind == "boss_beaten":
        return unlock.topic in stats.bosses_beaten if unlock.topic else bool(stats.bosses_beaten)
    if unlock.kind == "rounds_won":
        return stats.rounds_won >= unlock.n and first_try_rate(stats.rounds_won, stats.first_try_wins) >= unlock.rate
    return False  # "drop": earned only from fights


def hat_earned(rounds_won: int, first_try_wins: int) -> bool:
    hat = rpg_items.get("legendary-straw-hat")
    assert hat is not None
    return unlock_met(hat.unlock, PlayerStats(1, rounds_won, first_try_wins, frozenset()))
