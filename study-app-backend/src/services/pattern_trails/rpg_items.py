"""Pattern Trails RPG registry: every helper, cosmetic and character a player can earn
or pick. The single source (spec-pattern-trails-rpg.md section 5a).

The database stores only keys (pt_inventory.item_key, pt_unlocks.item_key,
pt_players.character_key), so adding an entry here needs no migration, no route
change and no frontend list: the frontend reads this catalog from
GET /pattern-trails/player.

How to add one:
- Pick a `key` (lowercase-hyphens, never reused), a `name`, and its `kind`.
- `unlock`: when it is earned (see Unlock). Helpers drop from fights instead.
- `effects`: only for helpers, power cosmetics and characters. Each is an effect
  TYPE that rpg_rules.py already knows (EFFECT_TYPES). A new effect type is one rule
  in rpg_rules.py plus a test.
- `sprite`: the key of its drawing in the frontend sprite map
  (study-app-frontend/src/components/trails/rpg/sprites.ts). `approved=False` until
  the user approves the art; unapproved entries never reach the player.
- Run tests/test_pattern_trails_rpg_items.py.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

HELPER = "helper"
COSMETIC = "cosmetic"
CHARACTER = "character"
KINDS = (HELPER, COSMETIC, CHARACTER)

# Cosmetic slots; a character draws a cosmetic at its matching anchor point.
SLOTS = ("head", "neck", "palette")

DEFAULT_CHARACTER = "kojo"


@dataclass(frozen=True)
class Unlock:
    """When an entry is earned. kind:
    - "default": everyone has it (Kojo).
    - "drop": never unlocked, only dropped by fights (helpers).
    - "level": level >= n.
    - "boss_beaten": any topic boss beaten, or the boss of `topic` when set.
    - "rounds_won": rounds_won >= n with first-try rate >= rate.
    """

    kind: str
    n: int = 0
    rate: float = 0.0
    topic: Optional[str] = None

    def describe(self) -> str:
        if self.kind == "level":
            return f"Level {self.n}"
        if self.kind == "boss_beaten":
            return f"Beat the {self.topic.replace('-', ' ')} boss" if self.topic else "Beat a topic boss"
        if self.kind == "rounds_won":
            return f"Win {self.n} rounds, {round(self.rate * 100)}% on the first Submit"
        if self.kind == "default":
            return "Ready from the start"
        return "Dropped by fights"


@dataclass(frozen=True)
class Effect:
    """An effect type from rpg_rules.EFFECT_TYPES and its amount."""

    type: str
    value: float = 0


@dataclass(frozen=True)
class Item:
    key: str
    name: str
    kind: str
    unlock: Unlock
    description: str = ""
    effects: tuple[Effect, ...] = field(default_factory=tuple)
    sprite: Optional[str] = None
    slot: Optional[str] = None  # cosmetics only
    approved: bool = True  # art approved by the user; False keeps it hidden


DROP = Unlock("drop")

ITEMS: tuple[Item, ...] = (
    # ── Helpers (pacing only, never a hint; not usable on bosses) ──────────────
    Item("extra-time", "Extra time", HELPER, DROP, "+5 min on this round.",
         effects=(Effect("extra_time", 5),), sprite="hourglass"),
    Item("second-chance", "Second chance", HELPER, DROP, "Your next wrong Submit costs no heart.",
         effects=(Effect("shield_next_wrong"),), sprite="heart"),
    Item("skip-the-wait", "Skip the wait", HELPER, DROP, "A waiting rematch is ready now.",
         effects=(Effect("skip_rematch_wait"),), sprite="bloom"),
    # ── Cosmetics ──────────────────────────────────────────────────────────────
    Item("red-scarf", "Red scarf", COSMETIC, Unlock("level", n=4), sprite="scarf", slot="neck"),
    Item("yarn-beanie", "Yarn beanie", COSMETIC, Unlock("boss_beaten"), sprite="beanie", slot="head"),
    Item("night-palette", "Night palette", COSMETIC, Unlock("level", n=8), sprite="night", slot="palette",
         approved=False),
    Item("legendary-straw-hat", "Legendary straw hat", COSMETIC, Unlock("rounds_won", n=100, rate=0.85),
         "Doubles helper drops and holds up to 6 of each.",
         effects=(Effect("drop_multiplier", 2), Effect("cap_bonus", 3)), sprite="straw-hat", slot="head"),
    # ── Characters (Kojo always tutors; a character only fights) ───────────────
    # Bonuses are off on boss fights (rpg_rules.active_effects).
    Item(DEFAULT_CHARACTER, "Kojo", CHARACTER, Unlock("default"), sprite="kojo"),
    # Names and art are placeholders until preview v3 is approved (spec section 8).
    Item("pip", "Pip", CHARACTER, Unlock("boss_beaten", topic="arrays"), "Starts every fight with 4 hearts.",
         effects=(Effect("extra_heart", 1),), sprite="pip", approved=False),
    Item("quill", "Quill", CHARACTER, Unlock("boss_beaten", topic="strings"), "+10% time on every round.",
         effects=(Effect("clock_bonus", 0.10),), sprite="quill", approved=False),
    Item("moss", "Moss", CHARACTER, Unlock("boss_beaten", topic="hash-table"), "A helper every 2 rounds won.",
         effects=(Effect("drop_every", 2),), sprite="moss", approved=False),
)

BY_KEY: dict[str, Item] = {item.key: item for item in ITEMS}


def get(key: str) -> Optional[Item]:
    return BY_KEY.get(key)


def of_kind(kind: str, *, include_unapproved: bool = False) -> list[Item]:
    return [item for item in ITEMS if item.kind == kind and (include_unapproved or item.approved)]


def helper_keys() -> list[str]:
    """Drop rotation order."""
    return [item.key for item in of_kind(HELPER)]
