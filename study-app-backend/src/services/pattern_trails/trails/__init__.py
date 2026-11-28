"""Pattern Trails content: every topic, path, problem pool, enemy and gate item.

Plain data, one module per topic, so a trail is changed by editing a list:
- Add a path: append a dict to the topic's PATHS (order = the order on the map).
- Remove a path: delete its dict. Reorder: move it.
- More or fewer rounds: set `rounds` on the path (one difficulty per round).
- More problems: add LeetCode slugs to the path's `pool` under their difficulty.
- A themed enemy: set `enemy` to a key in ENEMIES (None = a generic one by tier).

Spec: .claude/plans/specs/spec-pattern-trails-rpg.md. Nothing here touches the
database; the seed (after migration 093) reads ALL_TOPICS. tests/test_pattern_trails_trails.py
checks the structure, so a typo fails a test instead of a seed.

Path fields
    slug            unique across all topics (lowercase-hyphens)
    title           shown on the map
    lecture         the lecture slug that opens the path (LCLecture)
    worked_example  the problem the lecture walks through; never drawn as a round
    summary         one line under the title
    cues            2-3 lines: what in a problem says "use this"
    pool            {"Easy": [...], "Medium": [...], "Hard": [...]} real LeetCode slugs
    rounds          optional; default DEFAULT_ROUNDS. Each entry is a difficulty.
    enemy           optional enemy key; None = generic by the path's tier
    gate_pattern    optional; paths that are the same pattern to a reader share one
                    (the union find variants), so the gate never asks to tell them apart
    needs_runner    optional reason; the path waits for editor runner support (no fights yet)

UNGRADABLE lists problems the editor's runner cannot grade yet (inputs or outputs it
cannot build). They stay in the pools for when it can, but a fight never draws them, so
round plans must fit without them.

Gate items (the topic boss): {"slug", "pattern", "cue"}. `pattern` is any path slug or
gate_pattern, also from another topic (a distractor). Gate problems are kept out of
the pools so nobody meets a gate problem they already solved in a round.
"""
from __future__ import annotations

from collections import Counter
from typing import Any, Optional

from . import (
    advanced,
    arrays,
    backtracking,
    binary_search,
    bit_manipulation,
    design,
    dp,
    graph,
    hash_table,
    heap,
    intervals,
    linked_list,
    math_matrix,
    sliding_window,
    stack,
    strings,
    tree,
)

DIFFICULTIES = ("Easy", "Medium", "Hard")

# The runner grades design classes, in-place answers, Node graphs, random pointers,
# cycles and node references since 2026-11-27. These two still need special input:
# two lists joined at a node, and an answer given as "tail connects to node index 1".
UNGRADABLE: dict[str, str] = {
    "intersection-of-two-linked-lists": "two lists joined at a node",
    "linked-list-cycle-ii": "answer is a node in a cycle",
}
DEFAULT_ROUNDS = ("Easy", "Easy", "Medium", "Medium", "Hard")

GENERIC_ENEMIES = ("off-by-one", "null-ghost", "loop-snail", "race-bats", "stack-golem", "leak-jelly")

# Generic enemies by tier (design-previews/pattern-trails-rpg). Repeated across paths
# until a path gets its own themed enemy.
ENEMIES: dict[str, dict[str, str]] = {
    "off-by-one": {"name": "Off-by-One", "tier": "Easy"},
    "null-ghost": {"name": "Null Ghost", "tier": "Easy"},
    "loop-snail": {"name": "Loop Snail", "tier": "Medium"},
    "race-bats": {"name": "Race Bats", "tier": "Medium"},
    "stack-golem": {"name": "Stack Golem", "tier": "Hard"},
    "leak-jelly": {"name": "Leak Jelly", "tier": "Hard"},
    "stretch-worm": {"name": "Stretch Worm", "tier": "Easy"},
    "tally-beetle": {"name": "Tally Beetle", "tier": "Medium"},
    "peak-goat": {"name": "Peak Goat", "tier": "Hard"},
    "squeeze-toad": {"name": "Squeeze Toad", "tier": "Medium"},
}

# Map order: foundations first, then graphs; the later lands (2026-11-28) follow.
ALL_TOPICS: list[dict[str, Any]] = [
    arrays.TOPIC,
    strings.TOPIC,
    hash_table.TOPIC,
    linked_list.TOPIC,
    stack.TOPIC,
    binary_search.TOPIC,
    sliding_window.TOPIC,
    tree.TOPIC,
    heap.TOPIC,
    intervals.TOPIC,
    math_matrix.TOPIC,
    bit_manipulation.TOPIC,
    graph.TOPIC,
    backtracking.TOPIC,
    dp.TOPIC,
    design.TOPIC,
    advanced.TOPIC,
]


def rounds_for(path: dict[str, Any]) -> tuple[str, ...]:
    return tuple(path.get("rounds") or DEFAULT_ROUNDS)


def tier_for(path: dict[str, Any]) -> str:
    """The most common round difficulty; a tie goes to the harder one."""
    counts = Counter(rounds_for(path))
    return max(DIFFICULTIES, key=lambda d: (counts[d], DIFFICULTIES.index(d)))


def enemy_for(path: dict[str, Any]) -> str:
    """The path's enemy key: its own, else a generic one of its tier (stable per slug)."""
    own: Optional[str] = path.get("enemy")
    if own:
        return own
    tier = tier_for(path)
    choices = sorted(k for k in GENERIC_ENEMIES if ENEMIES[k]["tier"] == tier)
    return choices[sum(map(ord, path["slug"])) % len(choices)]


def fight_pool(path: dict[str, Any]) -> dict[str, list[str]]:
    """The problems a fight may draw today: the pool without UNGRADABLE ones."""
    return {d: [s for s in slugs if s not in UNGRADABLE] for d, slugs in path["pool"].items()}


def pattern_of(path: dict[str, Any]) -> str:
    return path.get("gate_pattern") or path["slug"]


# A path whose own lecture is not recorded yet plays a related curated lecture
# (lecture_service.CATALOG) instead of falling back to notes. Only where that lecture's
# worked problem is not one of the path's round problems (a test checks), so the video
# never solves a fight round. The path's own lecture wins as soon as it exists.
RELATED_LECTURES: dict[str, str] = {
    "reverse-in-place": "two-pointers-opposite",
    "two-pointers-with-a-gap": "fast-slow-pointers",
    "sliding-window-shortest-valid-window": "sliding-window-variable",
    "xor-pairing-find-the-missing-number": "bit-tricks",
    "grid-bfs": "grid-dfs-bfs",
    "union-find-quick-union": "union-find",
    "union-find-path-compression": "union-find",
}


def lesson_lecture(own: Optional[str], recorded: set[str]) -> Optional[str]:
    """The lecture a path's lesson plays: its own once recorded, else a recorded related
    one, else None (the lesson shows Kojo's notes, with no failed video fetch)."""
    if not own or own in recorded:
        return own if own in recorded else None
    related = RELATED_LECTURES.get(own)
    return related if related in recorded else None


# Each topic's boss (the gate), by key.
BOSSES: dict[str, str] = {t["boss"]["key"]: t["boss"]["name"] for t in ALL_TOPICS}


def enemy_info(key: Optional[str], *, boss: bool = False) -> tuple[str, str, str]:
    """(key, name, tier) for a path enemy or a topic boss key; unknown keys fall back
    to a generic one so a fight never breaks on a content typo."""
    if boss:
        if key and key in BOSSES:
            return key, BOSSES[key], "Boss"
        return "boss", "Boss", "Boss"
    if key and key in ENEMIES:
        return key, ENEMIES[key]["name"], ENEMIES[key]["tier"]
    return "off-by-one", ENEMIES["off-by-one"]["name"], ENEMIES["off-by-one"]["tier"]
