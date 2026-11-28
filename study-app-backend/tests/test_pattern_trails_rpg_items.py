"""The RPG registry (spec-pattern-trails-rpg.md section 5a): keys unique, unlocks and
effects parse, sprites exist, and the straw hat keeps its power."""
import re
from pathlib import Path

import pytest

from src.services.pattern_trails import rpg_items, rpg_rules
from src.services.pattern_trails.trails import ALL_TOPICS

KEY = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
UNLOCK_KINDS = {"default", "drop", "level", "boss_beaten", "rounds_won"}
SPRITES = Path(__file__).resolve().parents[2] / "study-app-frontend/src/components/trails/rpg/sprites.ts"
TOPIC_SLUGS = {t["slug"] for t in ALL_TOPICS}


def test_keys_are_unique_and_clean():
    keys = [item.key for item in rpg_items.ITEMS]
    assert len(keys) == len(set(keys))
    assert all(KEY.match(k) for k in keys)


@pytest.mark.parametrize("item", rpg_items.ITEMS, ids=lambda i: i.key)
def test_entry_parses(item):
    assert item.name and item.kind in rpg_items.KINDS
    assert item.unlock.kind in UNLOCK_KINDS
    for effect in item.effects:
        assert effect.type in rpg_rules.EFFECT_TYPES, effect.type
    if item.kind == rpg_items.HELPER:
        assert item.unlock.kind == "drop" and item.effects
    else:
        assert item.unlock.kind != "drop"
    if item.kind == rpg_items.COSMETIC:
        assert item.slot in rpg_items.SLOTS
    else:
        assert item.slot is None
    if item.kind == rpg_items.CHARACTER:
        assert all(e.type in rpg_rules.CHARACTER_EFFECTS for e in item.effects)
        assert len(item.effects) <= 1, "one bonus per character"
    if item.unlock.kind == "boss_beaten" and item.unlock.topic:
        assert item.unlock.topic in TOPIC_SLUGS
    assert item.sprite and KEY.match(item.sprite)


def test_kojo_is_the_default_character():
    kojo = rpg_items.get(rpg_items.DEFAULT_CHARACTER)
    assert kojo is not None and kojo.kind == rpg_items.CHARACTER
    assert kojo.unlock.kind == "default" and not kojo.effects and kojo.approved


def test_straw_hat_keeps_its_power():
    hat = rpg_items.get("legendary-straw-hat")
    assert hat is not None and hat.name == "Legendary straw hat"
    assert {(e.type, e.value) for e in hat.effects} == {("drop_multiplier", 2), ("cap_bonus", 3)}
    assert (hat.unlock.kind, hat.unlock.n, hat.unlock.rate) == ("rounds_won", 100, 0.85)


def test_no_helper_reveals_an_answer():
    """Rewards are pacing only: helper effects are time, a shield or a rematch wait."""
    for item in rpg_items.of_kind(rpg_items.HELPER, include_unapproved=True):
        assert {e.type for e in item.effects} <= {"extra_time", "shield_next_wrong", "skip_rematch_wait"}


@pytest.mark.skipif(not SPRITES.exists(), reason="frontend sprite map not built yet")
def test_every_approved_sprite_is_drawn():
    text = SPRITES.read_text(encoding="utf-8")
    for item in rpg_items.ITEMS:
        if item.approved:
            assert re.search(rf'["\']?{re.escape(item.sprite)}["\']?\s*:', text), f"no sprite for {item.key}"
