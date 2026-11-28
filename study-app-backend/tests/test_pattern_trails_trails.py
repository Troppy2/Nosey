"""Structure checks for the Pattern Trails content (src/services/pattern_trails/trails).

Offline: no database and no network. Whether each slug exists on LeetCode (and is
free) is checked separately before a seed; this only guards the shape, so an edit
that breaks a path fails here instead of during a prod seed.
"""
import re

import pytest

from src.services.pattern_trails.trails import (
    ALL_TOPICS,
    DIFFICULTIES,
    ENEMIES,
    GENERIC_ENEMIES,
    RELATED_LECTURES,
    UNGRADABLE,
    enemy_for,
    fight_pool,
    lesson_lecture,
    pattern_of,
    rounds_for,
)

SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
PATHS = [(topic, path) for topic in ALL_TOPICS for path in topic["paths"]]
PATTERNS = {pattern_of(path) for _, path in PATHS}
POOL_SLUGS = {slug for _, path in PATHS for slugs in path["pool"].values() for slug in slugs}


def _ids(items):
    return [path["slug"] for _, path in items]


def test_topic_and_path_slugs_are_unique():
    topic_slugs = [t["slug"] for t in ALL_TOPICS]
    assert len(topic_slugs) == len(set(topic_slugs))
    path_slugs = _ids(PATHS)
    assert len(path_slugs) == len(set(path_slugs)), "path slugs must be unique across topics"


def test_every_topic_has_a_boss_and_paths():
    for topic in ALL_TOPICS:
        assert SLUG.match(topic["slug"]) and topic["title"]
        assert SLUG.match(topic["boss"]["key"]) and topic["boss"]["name"]
        assert topic["paths"], topic["slug"]


@pytest.mark.parametrize("topic,path", PATHS, ids=_ids(PATHS))
def test_path_shape(topic, path):
    assert SLUG.match(path["slug"])
    assert path["title"] and path["summary"]
    assert SLUG.match(path["lecture"])
    assert SLUG.match(path["worked_example"])
    assert 2 <= len(path["cues"]) <= 3
    assert set(path["pool"]) == set(DIFFICULTIES)
    every = [slug for slugs in path["pool"].values() for slug in slugs]
    assert all(SLUG.match(s) for s in every)
    assert len(every) == len(set(every)), "a problem is listed twice in one pool"
    assert path["worked_example"] not in every, "the lecture's worked example is never a round"
    if path.get("enemy"):
        assert path["enemy"] in ENEMIES
    assert enemy_for(path) in ENEMIES


@pytest.mark.parametrize("topic,path", PATHS, ids=_ids(PATHS))
def test_round_plan_fits_the_real_pool(topic, path):
    """Every round can be a real problem the editor grades today, plus one spare per
    difficulty so a retreat draws a fresh real problem (user, 2026-11-28). Kojo only
    tops up past that."""
    rounds = rounds_for(path)
    assert 2 <= len(rounds) <= 8
    assert all(d in DIFFICULTIES for d in rounds)
    if path.get("needs_runner"):
        return  # waiting on runner support; it has no fights until then
    pool = fight_pool(path)
    for difficulty in DIFFICULTIES:
        need = rounds.count(difficulty)
        have = len(pool[difficulty])
        if need:
            assert have >= need + 1, f"{difficulty}: {need} rounds need {need + 1} gradable real problems, have {have}"


def test_only_known_slugs_are_ungradable():
    assert set(UNGRADABLE) <= POOL_SLUGS


@pytest.mark.parametrize("topic", ALL_TOPICS, ids=[t["slug"] for t in ALL_TOPICS])
def test_gate_is_a_fair_boss(topic):
    gate = topic["gate"]
    own = {pattern_of(p) for p in topic["paths"]}
    assert len(gate) >= 5, "a gate draws 5 items"
    slugs = [item["slug"] for item in gate]
    assert len(slugs) == len(set(slugs))
    for item in gate:
        assert SLUG.match(item["slug"]) and item["cue"]
        assert item["pattern"] in PATTERNS, f"unknown pattern {item['pattern']}"
        assert item["slug"] not in POOL_SLUGS, f"{item['slug']} is also a round problem"
        assert item["slug"] not in UNGRADABLE, f"{item['slug']} cannot be graded in the editor"
    assert sum(item["pattern"] in own for item in gate) >= 3, "at least 3 items from the topic's own paths"
    # More than one right answer across the gate, so picking the only pattern never wins.
    assert len({item["pattern"] for item in gate}) >= 2


def test_sliding_window_paths_have_themed_enemies_others_stay_generic():
    expected_themed = {
        "sliding-window-variable": "stretch-worm",
        "sliding-window-counts": "tally-beetle",
        "monotonic-deque": "peak-goat",
        "shortest-valid-window": "squeeze-toad",
    }
    for topic, path in PATHS:
        slug = path["slug"]
        if topic["slug"] == "sliding-window":
            assert enemy_for(path) == expected_themed[slug]
        else:
            assert enemy_for(path) in GENERIC_ENEMIES


def test_related_lectures_are_curated_and_never_solve_a_round():
    from src.services.lecture_service import CATALOG_BY_SLUG

    lectures = {path["lecture"]: path for _, path in PATHS}
    for own, related in RELATED_LECTURES.items():
        assert own in lectures, f"{own} is no path's lecture"
        assert related in CATALOG_BY_SLUG, f"{related} is not a curated lecture"
        pool = {s for slugs in lectures[own]["pool"].values() for s in slugs}
        assert CATALOG_BY_SLUG[related].problem_slug not in pool, f"{related} solves a round of {own}"


def test_lesson_lecture_prefers_own_then_related():
    assert lesson_lecture("grid-bfs", {"grid-bfs", "grid-dfs-bfs"}) == "grid-bfs"
    assert lesson_lecture("grid-bfs", {"grid-dfs-bfs"}) == "grid-dfs-bfs"
    assert lesson_lecture("grid-bfs", set()) is None
    assert lesson_lecture("cursor-parsing", set()) is None
    assert lesson_lecture(None, {"x"}) is None
