"""Practice questions for a lecture, shown beside its video.

They come from the Pattern Trails path the lecture belongs to (its fight pool). Lectures
with no path of their own use a related path's pool, or the short list below. Gate
problems are never listed: a gate must not be recognised from a lecture's own page.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.pattern_trail import PTPathProblem, PTSubtopic
from src.services import lc_catalog
from src.services.lc_catalog import CatalogProblem
from src.services.pattern_trails.trails import RELATED_LECTURES

_ORDER = {"Easy": 0, "Medium": 1, "Hard": 2}

# Lectures no trail path plays. tests/test_lectures.py checks every slug is a built-in
# problem, is not a gate problem and is not the one the lecture solves.
HAND_PICKED: dict[str, tuple[str, ...]] = {
    "kadane": (
        "best-time-to-buy-and-sell-stock", "maximum-ascending-subarray-sum", "maximum-product-subarray",
        "maximum-sum-circular-subarray", "best-sightseeing-pair",
    ),
    "bucket-sort": (
        "find-all-numbers-disappeared-in-an-array", "sort-characters-by-frequency", "top-k-frequent-words",
        "sort-colors", "first-missing-positive", "maximum-frequency-stack",
    ),
    "binary-search-answer": (
        "sqrtx", "arranging-coins", "kth-smallest-element-in-a-sorted-matrix", "k-th-smallest-prime-fraction",
        "find-k-th-smallest-pair-distance", "swim-in-rising-water",
    ),
    "tree-bfs": (
        "minimum-depth-of-binary-tree", "maximum-depth-of-binary-tree", "binary-tree-level-order-traversal",
        "serialize-and-deserialize-binary-tree",
    ),
    "bst-inorder": (
        "two-sum-iv-input-is-a-bst", "validate-binary-search-tree", "lowest-common-ancestor-of-a-binary-search-tree",
        "construct-binary-tree-from-preorder-and-inorder-traversal",
    ),
    "dp-unbounded": (
        "climbing-stairs", "n-th-tribonacci-number", "coin-change-ii", "integer-break",
        "number-of-dice-rolls-with-target-sum",
    ),
    "lis": (
        "is-subsequence", "increasing-triplet-subsequence", "maximum-length-of-pair-chain", "russian-doll-envelopes",
        "longest-increasing-path-in-a-matrix",
    ),
    "merge-intervals": (
        "check-if-all-the-integers-in-a-range-are-covered", "merge-intervals", "insert-interval",
        "remove-covered-intervals", "minimum-number-of-arrows-to-burst-balloons", "interval-list-intersections",
        "data-stream-as-disjoint-intervals",
    ),
}


async def _pool(session: AsyncSession, lecture_slugs: list[str]) -> list[str]:
    return list((await session.execute(
        select(PTPathProblem.problem_slug)
        .join(PTSubtopic, PTSubtopic.id == PTPathProblem.subtopic_id)
        .where(PTSubtopic.lecture_slug.in_(lecture_slugs))
        .order_by(PTPathProblem.id)
    )).scalars().all())


async def practice_problems(session: AsyncSession, lecture_slug: str, worked_problem: str) -> list[CatalogProblem]:
    """Easy to hard, without the problem the lecture already solves."""
    slugs = await _pool(session, [lecture_slug]) or list(HAND_PICKED.get(lecture_slug, ()))
    if not slugs:
        borrowed = [own for own, related in RELATED_LECTURES.items() if related == lecture_slug]
        slugs = await _pool(session, borrowed) if borrowed else []
    problems = [p for slug in dict.fromkeys(slugs) if slug != worked_problem and (p := lc_catalog.get(slug))]
    return sorted(problems, key=lambda p: _ORDER.get(p.difficulty, 1))
