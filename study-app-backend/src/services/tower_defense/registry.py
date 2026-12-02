"""Tower Defense registry: every board, tower and cosmetic. The single source
(spec: .claude/plans/specs/todo-tower-defense.md, section 0; numbers from the design
preview, section 14).

The database stores only keys (td_board_progress.board, td_unlocks.item_key,
td_players.equip_*), so adding an entry here needs no migration. The frontend reads
this catalog from GET /tower-defense/profile.

Cosmetic effects are applied by the game in the browser; the server only says what
is earned and what is equipped. A new effect type needs the matching rule in the
frontend engine.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

# ── Boards ────────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class Board:
    key: str
    name: str
    # Best wave on any board that opens this one. 0 = open from the start.
    unlock_wave: int


BOARDS: tuple[Board, ...] = (
    Board("b", "Stone plots", 0),
    Board("a", "Open field", 10),
    Board("c", "Two roads", 20),
)
DEFAULT_BOARD = "b"
BOARD_BY_KEY: dict[str, Board] = {b.key: b for b in BOARDS}

# ── Towers ────────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class Tower:
    key: str
    name: str
    # Best wave on the board being played that opens this tower. 0 = from the start.
    unlock_wave: int


TOWERS: tuple[Tower, ...] = (
    Tower("post", "Kibble post", 0),
    Tower("yarn", "Yarn spool", 0),
    Tower("jug", "Milk jug", 0),
    Tower("laser", "Laser pointer", 8),
    Tower("catapult", "Sardine catapult", 15),
    Tower("catnip", "Catnip pot", 25),
)

# ── Cosmetics ─────────────────────────────────────────────────────────────────

SLOTS = ("head", "neck", "paw")

# Milestone stats (td_players counters, or the best wave over every board).
STAT_DECKS_REVIEWED = "decks_reviewed"
STAT_BEST_STREAK = "best_streak"
STAT_BEST_WAVE = "best_wave"
STAT_TOTAL_RIGHT = "total_right"
STAT_BOSSES = "bosses_beaten"
STAT_CLEAN_STREAK = "best_clean_streak"
STATS = (STAT_DECKS_REVIEWED, STAT_BEST_STREAK, STAT_BEST_WAVE, STAT_TOTAL_RIGHT, STAT_BOSSES, STAT_CLEAN_STREAK)


@dataclass(frozen=True)
class Milestone:
    stat: str
    n: int
    goal: str  # shown on the wardrobe card


@dataclass(frozen=True)
class Effect:
    """What a cosmetic changes in a game. Types the frontend engine knows:
    extra_food, power_up_every, start_coins, wrong_wait_s, sell_refund,
    coins_per_right, power_up_slots, range_bonus (only `towers`), free_leak."""

    type: str
    value: float
    towers: tuple[str, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class Cosmetic:
    key: str
    name: str
    slot: str
    sprite: str  # key in the frontend sprite map
    description: str
    effect: Effect
    milestone: Milestone


COSMETICS: tuple[Cosmetic, ...] = (
    Cosmetic("chef-hat", "Chef hat", "head", "chef-hat-piece", "The bowl holds 6 portions instead of 5.",
             Effect("extra_food", 1), Milestone(STAT_DECKS_REVIEWED, 1, "Review a whole deck")),
    Cosmetic("party-hat", "Party hat", "head", "party-hat-piece",
             "Power-ups drop every 4 right answers in a row instead of 5.",
             Effect("power_up_every", 4), Milestone(STAT_BEST_STREAK, 15, "Answer 15 in a row")),
    Cosmetic("paper-crown", "Paper crown", "head", "paper-crown-piece", "Start every game with +50 coins.",
             Effect("start_coins", 50), Milestone(STAT_BEST_WAVE, 30, "Reach wave 30")),
    Cosmetic("bell-collar", "Bell collar", "neck", "bell-collar-piece",
             "1s wait after a wrong answer instead of 2s.",
             Effect("wrong_wait_s", 1), Milestone(STAT_TOTAL_RIGHT, 100, "100 right answers in tower defense")),
    Cosmetic("bandana", "Bandana", "neck", "bandana-piece", "Selling a tower gives back 75% instead of 50%.",
             Effect("sell_refund", 0.75), Milestone(STAT_BEST_WAVE, 10, "Reach wave 10")),
    Cosmetic("bow-tie", "Bow tie", "neck", "bowtie-piece", "+5 coins for every right answer.",
             Effect("coins_per_right", 5), Milestone(STAT_BEST_WAVE, 20, "Reach wave 20")),
    Cosmetic("fish-bone", "Fish bone", "paw", "fishbone-piece", "4 power-up slots instead of 3.",
             Effect("power_up_slots", 4), Milestone(STAT_BOSSES, 3, "Beat 3 bosses")),
    Cosmetic("feather-toy", "Feather toy", "paw", "feather-piece", "Laser pointer and Yarn spool get +0.5 range.",
             Effect("range_bonus", 0.5, ("laser", "yarn")), Milestone(STAT_BOSSES, 10, "Beat 10 bosses")),
    Cosmetic("pot-lid", "Pot lid", "paw", "lid-piece",
             "The first monster to reach the bowl each wave eats nothing.",
             Effect("free_leak", 1), Milestone(STAT_CLEAN_STREAK, 5, "Clear 5 waves in a row with no food lost")),
)
COSMETIC_BY_KEY: dict[str, Cosmetic] = {c.key: c for c in COSMETICS}


def cosmetic(key: Optional[str]) -> Optional[Cosmetic]:
    return COSMETIC_BY_KEY.get(key or "")


# ── Drawn characters ──────────────────────────────────────────────────────────

MAX_CHARACTERS = 3
CHAR_COLS = 14
CHAR_ROWS = 12
# "." is empty; the rest are the game palette (PixelSprite.tsx TONES, minus the
# landscape-only keys).
CHAR_PALETTE = frozenset(".#dDmlbwWkenrycIispPog")
PINS = ("head", "neck", "paw")
# Pins may sit outside the grid (a hat floats above the head).
PIN_X = (-4, CHAR_COLS + 3)
PIN_Y = (-6, CHAR_ROWS + 3)
NAME_MAX = 24

# ── Run numbers ───────────────────────────────────────────────────────────────

BOSS_EVERY = 5
XP_PER_WAVE = 5
XP_PER_BOSS_WAVE = 15
XP_DAILY_CAP = 100
XP_SOURCE_KIND = "td_run"
