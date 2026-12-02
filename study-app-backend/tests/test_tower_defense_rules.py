"""Tower Defense pure rules and registry (services/tower_defense)."""
from __future__ import annotations

import pytest

from src.services.tower_defense import registry as reg
from src.services.tower_defense import rules


def test_run_xp_pays_5_a_wave_and_15_a_boss_wave():
    assert rules.run_xp(0) == 0
    assert rules.run_xp(4) == 20
    assert rules.run_xp(5) == 4 * 5 + 15
    assert rules.run_xp(12) == 10 * 5 + 2 * 15
    assert rules.run_xp(-3) == 0


def test_capped_xp_respects_the_daily_cap():
    assert rules.capped_xp(70, 0) == 70
    assert rules.capped_xp(70, 50) == 50
    assert rules.capped_xp(70, 100) == 0
    assert rules.capped_xp(70, 140) == 0


def test_boards_open_on_the_best_wave_over_every_board():
    assert rules.boards_unlocked({}) == ["b"]
    assert rules.boards_unlocked({"b": 9}) == ["b"]
    assert rules.boards_unlocked({"b": 10}) == ["b", "a"]
    assert rules.boards_unlocked({"b": 12, "a": 20}) == ["b", "a", "c"]


def test_towers_open_per_board_best_wave():
    assert rules.towers_unlocked(0) == ["post", "yarn", "jug"]
    assert rules.towers_unlocked(8) == ["post", "yarn", "jug", "laser"]
    assert rules.towers_unlocked(25) == [t.key for t in reg.TOWERS]


def test_cosmetics_earned_from_milestones():
    stats = rules.stat_values({reg.STAT_DECKS_REVIEWED: 1, reg.STAT_BOSSES: 3}, {"b": 10})
    assert set(rules.cosmetics_earned(stats)) == {"chef-hat", "fish-bone", "bandana"}


def test_registry_is_consistent():
    keys = [c.key for c in reg.COSMETICS]
    assert len(keys) == len(set(keys)) == 9
    for c in reg.COSMETICS:
        assert c.slot in reg.SLOTS
        assert c.milestone.stat in reg.STATS
        assert c.milestone.n > 0
        assert "\u2014" not in c.description + c.milestone.goal
    assert sum(c.slot == "head" for c in reg.COSMETICS) == 3
    assert reg.BOARD_BY_KEY[reg.DEFAULT_BOARD].unlock_wave == 0


def test_check_equipment():
    owned = {"chef-hat", "bandana"}
    assert rules.check_equipment({"head": "chef-hat", "neck": None}, owned) == {
        "head": "chef-hat", "neck": None, "paw": None,
    }
    with pytest.raises(ValueError, match="slot"):
        rules.check_equipment({"neck": "chef-hat"}, owned)
    with pytest.raises(ValueError, match="not earned"):
        rules.check_equipment({"paw": "pot-lid"}, owned)
    with pytest.raises(ValueError, match="Unknown"):
        rules.check_equipment({"head": "top-hat"}, owned)


def _grid(fill: str = ".") -> list[str]:
    return [fill * reg.CHAR_COLS for _ in range(reg.CHAR_ROWS)]


def test_check_pixels():
    rows = _grid()
    rows[5] = "....kkkk......"
    assert rules.check_pixels(rows).split("\n") == rows
    with pytest.raises(ValueError, match="Draw"):
        rules.check_pixels(_grid())
    with pytest.raises(ValueError, match="rows"):
        rules.check_pixels(rows[:-1])
    bad = list(rows)
    bad[0] = "Z" * reg.CHAR_COLS
    with pytest.raises(ValueError, match="palette"):
        rules.check_pixels(bad)
    short = list(rows)
    short[0] = "..."
    with pytest.raises(ValueError, match="wide"):
        rules.check_pixels(short)


def test_check_pins_and_name():
    assert rules.check_pins({"head": [5, -3], "neck": [5, 8], "paw": [11, 6]})["head"] == [5, -3]
    with pytest.raises(ValueError, match="off the canvas"):
        rules.check_pins({"head": [5, -30], "neck": [5, 8], "paw": [11, 6]})
    with pytest.raises(ValueError, match="paw"):
        rules.check_pins({"head": [5, -3], "neck": [5, 8]})
    assert rules.check_name("  Toast   the  cat ") == "Toast the cat"
    with pytest.raises(ValueError):
        rules.check_name("   ")
    with pytest.raises(ValueError):
        rules.check_name("x" * 25)
