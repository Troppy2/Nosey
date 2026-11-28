"""Seed every Pattern Trails topic from the content modules (trails/). Needs migration
093. Idempotent: run it again after editing a trail and only the changes land.

Two passes: first every topic with its paths and pools, then the gate items, because
a gate distractor can name a path in another topic (it must exist first).

    python -m src.services.pattern_trails.seed_trails            # every topic
    python -m src.services.pattern_trails.seed_trails sliding-window graph

Spec: .claude/plans/specs/spec-pattern-trails-rpg.md. Prod seeding needs the user's
approval; run it against a sandbox DB first (DATABASE_URL).
"""
from __future__ import annotations

import asyncio
import json
import sys
from typing import Any, Iterable, Optional

from sqlalchemy.ext.asyncio import AsyncSession

from src.services.pattern_trails.content import GateItemIn, SubtopicIn, TopicIn, upsert_topic
from src.services.pattern_trails.trails import ALL_TOPICS, enemy_for, fight_pool, rounds_for


def topic_in(topic: dict[str, Any], sort_order: int, *, with_gate: bool) -> TopicIn:
    return TopicIn(
        slug=topic["slug"],
        title=topic["title"],
        sort_order=sort_order,
        boss_key=topic["boss"]["key"],
        subtopics=[
            SubtopicIn(
                slug=path["slug"],
                title=path["title"],
                summary=path["summary"],
                lecture_slug=path["lecture"],
                cues=path["cues"],
                pool=fight_pool(path),
                rounds=list(rounds_for(path)),
                enemy_key=enemy_for(path),
                gate_pattern=path.get("gate_pattern"),
            )
            for path in topic["paths"]
        ],
        gate_items=[
            GateItemIn(problem_slug=item["slug"], right_subtopic_slug=item["pattern"], cue=item["cue"])
            for item in topic["gate"]
        ]
        if with_gate
        else [],
    )


async def seed_topics(session: AsyncSession, slugs: Optional[Iterable[str]] = None) -> list[dict]:
    wanted = set(slugs or [])
    topics = [(order, t) for order, t in enumerate(ALL_TOPICS) if not wanted or t["slug"] in wanted]
    for order, topic in topics:
        await upsert_topic(session, topic_in(topic, order, with_gate=False))
    return [(await upsert_topic(session, topic_in(topic, order, with_gate=True))).as_dict() for order, topic in topics]


async def main(argv: list[str]) -> list[dict]:
    from src.database import async_session_maker

    async with async_session_maker() as session:
        return await seed_topics(session, argv or None)


if __name__ == "__main__":
    print(json.dumps(asyncio.run(main(sys.argv[1:])), indent=2))
