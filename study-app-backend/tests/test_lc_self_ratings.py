"""Re-rating a problem's difficulty: only the newest rating per problem counts toward
weakness, and GET /leetcode/self-ratings returns that newest answer per problem."""
from __future__ import annotations

from collections import namedtuple
from datetime import datetime, timedelta, timezone

import pytest

from src.services.scoring_service import latest_self_ratings
from tests.test_mcp_connector import client, seeded  # noqa: F401  (fixtures)

Row = namedtuple("Row", "topic subtopic event_type problem_slug occurred_at")
T0 = datetime(2026, 11, 29, 12, tzinfo=timezone.utc)


def test_latest_self_ratings_keeps_newest_per_problem() -> None:
    rows = [
        Row("arrays", None, "self_rated_brutal", "two-sum", T0),
        Row("arrays", None, "hint_used", "two-sum", T0 + timedelta(minutes=1)),
        Row("arrays", None, "self_rated_easy", "two-sum", T0 + timedelta(minutes=2)),
        Row("arrays", None, "self_rated_hard", "valid-anagram", T0),
        Row("arrays", None, "self_rated_hard", None, T0),
    ]
    kept = latest_self_ratings(rows)
    assert [r.event_type for r in kept] == ["hint_used", "self_rated_easy", "self_rated_hard", "self_rated_hard"]


def test_latest_self_ratings_tie_goes_to_later_row() -> None:
    rows = [
        Row("arrays", None, "self_rated_hard", "two-sum", T0),
        Row("arrays", None, "self_rated_medium", "two-sum", T0),
    ]
    assert [r.event_type for r in latest_self_ratings(rows)] == ["self_rated_medium"]


async def _rate(client, slug: str, rating: str) -> None:  # noqa: F811
    res = await client.post(
        "/leetcode/struggle-event",
        json={"topic": "arrays-hashing", "event_type": f"self_rated_{rating}", "problem_slug": slug},
    )
    assert res.status_code == 204


@pytest.mark.asyncio
async def test_self_ratings_route_returns_newest(client) -> None:  # noqa: F811
    assert (await client.get("/leetcode/self-ratings")).json() == {}
    await _rate(client, "two-sum", "hard")
    await _rate(client, "two-sum", "easy")
    await _rate(client, "valid-anagram", "brutal")
    assert (await client.get("/leetcode/self-ratings")).json() == {"two-sum": "easy", "valid-anagram": "brutal"}


@pytest.mark.asyncio
async def test_rerate_replaces_weight_instead_of_stacking(client) -> None:  # noqa: F811
    await _rate(client, "two-sum", "brutal")
    topics = (await client.get("/leetcode/weakness")).json()["weakness"]["topics"]
    assert [t["topic"] for t in topics] == ["arrays-hashing"]

    # Medium carries no weight, so once it replaces brutal the topic is no longer weak.
    await _rate(client, "two-sum", "medium")
    assert (await client.get("/leetcode/weakness")).json()["weakness"]["topics"] == []
