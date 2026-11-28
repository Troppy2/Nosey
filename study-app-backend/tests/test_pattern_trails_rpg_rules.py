"""Pattern Trails RPG pure rules (spec-pattern-trails-rpg.md sections 2 and 4)."""
import random

import pytest

from src.services.pattern_trails import rpg_items, rpg_rules as r
from src.services.pattern_trails.rpg_items import Unlock

HAT = rpg_items.get("legendary-straw-hat")
PIP = rpg_items.get("pip")
QUILL = rpg_items.get("quill")
MOSS = rpg_items.get("moss")
KOJO = rpg_items.get("kojo")
SCARF = rpg_items.get("red-scarf")


# ── Levels ────────────────────────────────────────────────────────────────────


def test_level_thresholds_match_the_spec():
    assert [r.xp_to_reach(n) for n in range(1, 6)] == [0, 50, 150, 300, 500]


@pytest.mark.parametrize(
    "xp,level", [(0, 1), (49, 1), (50, 2), (149, 2), (150, 3), (299, 3), (300, 4), (499, 4), (500, 5), (-5, 1)]
)
def test_level_for(xp, level):
    assert r.level_for(xp) == level


def test_level_for_is_consistent_far_out():
    for xp in range(0, 200_000, 37):
        level = r.level_for(xp)
        assert r.xp_to_reach(level) <= xp < r.xp_to_reach(level + 1)


def test_level_info():
    info = r.level_info(200)
    assert (info.level, info.level_start_xp, info.next_level_xp) == (3, 150, 300)


# ── Time and XP ───────────────────────────────────────────────────────────────


def test_time_limits():
    assert r.time_limit_s("Easy") == 900
    assert r.time_limit_s("Medium") == 1500
    assert r.time_limit_s("hard") == 2400
    assert r.time_limit_s("Hard", boss=True) == 3000
    assert r.time_limit_s("Easy", clock_bonus=0.10) == 990
    assert r.time_limit_s("Easy", boss=True, clock_bonus=0.10) == round(900 * 1.25 * 1.1)
    assert r.time_limit_s("Easy", 600) == 600
    assert r.time_limit_s("weird") == 1500


def test_speed_factor():
    assert r.speed_factor(0, 1000) == 1.0
    assert r.speed_factor(800, 1000) == 1.0
    assert r.speed_factor(801, 1000) == 0.75
    assert r.speed_factor(1000, 1000) == 0.75
    assert r.speed_factor(1001, 1000) == 0.5


def test_round_xp():
    assert r.round_xp("Easy", 10, 900, first_try=False) == 10
    assert r.round_xp("Medium", 10, 1500, first_try=True) == 25
    assert r.round_xp("Hard", 10, 2400, first_try=False, boss=True) == 80
    assert r.round_xp("Hard", 3000, 2400, first_try=False) == 20  # over time, still a win
    assert r.round_xp("Medium", 10, 1500, first_try=False, xp_boost=0.10) == 22


def test_other_xp():
    assert r.rematch_xp("Medium") == 5
    assert r.rematch_xp("Easy") == 3  # 2.5 rounds half up
    assert r.round_xp("Easy", 10, 900, first_try=True) == 13  # 12.5
    assert r.writeup_xp("Hard") == 20
    assert r.writeup_xp("Easy", boss=True) == 10
    assert r.defeat_xp() == 25
    assert r.defeat_xp(boss=True) == 50


# ── Rounds ────────────────────────────────────────────────────────────────────


POOL = {"Easy": ["a", "b", "c"], "Medium": ["m1", "m2"], "Hard": ["h1"]}


def test_round_plan_default_and_cleanup():
    assert r.round_plan(None) == r.DEFAULT_ROUNDS
    assert r.round_plan(["easy", "HARD"]) == ("Easy", "Hard")


def test_next_round_problem_prefers_unseen_and_skips_won():
    rng = random.Random(1)
    pick = r.next_round_problem(POOL, r.DEFAULT_ROUNDS, 0, won_in_fight={"a"}, seen={"b"}, rng=rng)
    assert pick == "c"
    pick = r.next_round_problem(POOL, r.DEFAULT_ROUNDS, 0, won_in_fight={"a"}, seen={"b", "c"}, rng=rng)
    assert pick in {"b", "c"}


def test_next_round_problem_excludes_the_retreated_problem():
    pick = r.next_round_problem(POOL, r.DEFAULT_ROUNDS, 4, won_in_fight=(), seen=(), exclude={"h1"},
                                rng=random.Random(0))
    assert pick is None  # Hard pool used up: Kojo tops it up


def test_next_round_problem_out_of_range():
    assert r.next_round_problem(POOL, ("Easy",), 3, won_in_fight=(), seen=(), rng=random.Random(0)) is None


def test_next_round_problem_is_deterministic_for_a_seed():
    a = r.next_round_problem(POOL, r.DEFAULT_ROUNDS, 0, won_in_fight=(), seen=(), rng=random.Random(7))
    b = r.next_round_problem(POOL, r.DEFAULT_ROUNDS, 0, won_in_fight=(), seen=(), rng=random.Random(7))
    assert a == b


def test_should_prefetch():
    big = {"Easy": list("abcdef"), "Medium": list("ghijkl"), "Hard": list("mnopqr")}
    assert not r.should_prefetch(big, r.DEFAULT_ROUNDS, 0, seen=(), won_in_fight=())
    assert not r.should_prefetch(POOL, r.DEFAULT_ROUNDS, 0, seen=(), won_in_fight=())  # 6 unseen ahead
    assert r.should_prefetch(POOL, r.DEFAULT_ROUNDS, 4, seen=(), won_in_fight=())  # only h1 left ahead
    seen = list("abcdefghijklmnop")
    assert r.should_prefetch(big, r.DEFAULT_ROUNDS, 0, seen=seen, won_in_fight=())  # q, r left
    # Only rounds still ahead count.
    assert not r.should_prefetch(big, ("Hard",), 0, seen=list("mn"), won_in_fight=())
    assert not r.should_prefetch(big, (), 0, seen=(), won_in_fight=())


def test_damage_share():
    assert r.damage_share(3, 4) == 0.75
    assert r.damage_share(0, 0) == 0.0
    assert r.damage_share(9, 4) == 1.0


def test_wrong_submit_costs_a_heart_and_retreats_at_zero():
    step = r.wrong_submit(3, False)
    assert (step.hearts, step.retreat) == (2, False)
    step = r.wrong_submit(1, False)
    assert (step.hearts, step.retreat) == (0, True)


def test_second_chance_blocks_one_heart():
    step = r.wrong_submit(1, True)
    assert (step.hearts, step.shield, step.shield_used, step.retreat) == (1, False, True, False)


# ── Effects ───────────────────────────────────────────────────────────────────


def test_kojo_has_no_bonus():
    assert r.active_effects(KOJO, [], boss=False) == r.Effects()
    assert r.max_hearts(r.Effects()) == 3
    assert r.helper_cap(r.Effects()) == 3


def test_character_bonuses_apply_off_boss_only():
    assert r.active_effects(PIP, [], boss=False).extra_hearts == 1
    assert r.active_effects(PIP, [], boss=True).extra_hearts == 0
    assert r.active_effects(QUILL, [], boss=False).clock_bonus == pytest.approx(0.10)
    assert r.active_effects(QUILL, [], boss=True).clock_bonus == 0
    assert r.active_effects(MOSS, [], boss=False).drop_every == 2


def test_hat_doubles_drops_and_raises_the_cap_even_on_bosses():
    effects = r.active_effects(KOJO, [HAT], boss=True)
    assert effects.drop_multiplier == 2
    assert r.helper_cap(effects) == 6


def test_hat_wins_over_better_drops():
    effects = r.active_effects(MOSS, [HAT], boss=False)
    assert (effects.drop_multiplier, effects.drop_every) == (2, None)


def test_plain_cosmetics_have_no_effect():
    assert r.active_effects(KOJO, [SCARF], boss=False) == r.Effects()


def test_extra_time_helper():
    assert r.extra_time_s(rpg_items.get("extra-time")) == 300
    assert r.extra_time_s(SCARF) == 0


# ── Drops ─────────────────────────────────────────────────────────────────────

KEYS = ["extra-time", "second-chance", "skip-the-wait"]


def test_one_helper_per_three_rounds_rotating():
    state = r.DropState(0, 0)
    got = []
    for _ in range(9):
        state = r.round_drop(state.rounds_since_drop, state.rotation, r.Effects(), refight=False, keys=KEYS)
        got.append(state.drops)
    assert [d for d in got if d] == [{"extra-time": 1}, {"second-chance": 1}, {"skip-the-wait": 1}]


def test_better_drops_and_hat_multiplier():
    state = r.round_drop(1, 0, r.Effects(drop_every=2), refight=False, keys=KEYS)
    assert state.drops == {"extra-time": 1}
    state = r.round_drop(2, 1, r.Effects(drop_multiplier=2), refight=False, keys=KEYS)
    assert state.drops == {"second-chance": 2}


def test_refights_drop_nothing():
    state = r.round_drop(2, 0, r.Effects(), refight=True, keys=KEYS)
    assert (state.drops, state.rounds_since_drop) == ({}, 2)


def test_boss_drop():
    assert r.boss_drop(r.Effects(), KEYS) == {k: 1 for k in KEYS}
    assert r.boss_drop(r.Effects(drop_multiplier=2), KEYS) == {k: 2 for k in KEYS}


def test_add_capped():
    assert r.add_capped({"a": 2}, {"a": 2, "b": 1}, 3) == {"a": 1, "b": 1}
    assert r.add_capped({"a": 5}, {"a": 1}, 3) == {}


# ── Unlocks ───────────────────────────────────────────────────────────────────


def _stats(level=1, won=0, first=0, bosses=()):
    return r.PlayerStats(level, won, first, frozenset(bosses))


def test_unlock_rules():
    assert r.unlock_met(Unlock("default"), _stats())
    assert not r.unlock_met(Unlock("drop"), _stats(level=99))
    assert r.unlock_met(Unlock("level", n=4), _stats(level=4))
    assert not r.unlock_met(Unlock("level", n=4), _stats(level=3))
    assert r.unlock_met(Unlock("boss_beaten"), _stats(bosses={"graph"}))
    assert not r.unlock_met(Unlock("boss_beaten"), _stats())
    assert r.unlock_met(Unlock("boss_beaten", topic="arrays"), _stats(bosses={"arrays"}))
    assert not r.unlock_met(Unlock("boss_beaten", topic="arrays"), _stats(bosses={"graph"}))


def test_hat_needs_100_rounds_at_85_percent_first_try():
    assert r.hat_earned(100, 85)
    assert not r.hat_earned(100, 84)
    assert not r.hat_earned(99, 99)
    assert r.hat_earned(200, 170)
