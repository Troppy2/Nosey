"""Lesson notes for any KojoCode problem (user, 2026-11-29).

A problem's Solutions tab shows Kojo's notes for every Pattern Trails path the problem
belongs to, so the pattern behind it is one click away outside the trails too. A path
"has" a problem when the problem is in its fight pool, is one of its steps, or is the
worked example of the path's lecture. Gate problems are kept out of the pools by the
content rules, so a gate never leaks its pattern through here.
"""
from __future__ import annotations

import json

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.lc_sync import LCLecture
from src.models.pattern_trail import PTPathProblem, PTStep, PTSubtopic, PTTopic
from src.schemas.leetcode_schema import LCLessonNote
from src.services.pattern_trails.trails import RELATED_LECTURES, lesson_lecture


def _cues(raw: str) -> list[str]:
    try:
        value = json.loads(raw or "[]")
    except ValueError:
        return []
    return [str(c) for c in value if isinstance(c, str) and c.strip()] if isinstance(value, list) else []


async def lessons_for_problem(session: AsyncSession, slug: str) -> list[LCLessonNote]:
    """The paths that teach this problem's pattern, in map order (topic, then path)."""
    worked = select(LCLecture.slug).where(LCLecture.problem_slug == slug)
    in_pool = select(PTPathProblem.subtopic_id).where(PTPathProblem.problem_slug == slug)
    in_steps = select(PTStep.subtopic_id).where(PTStep.problem_slug == slug)
    rows = (
        await session.execute(
            select(PTSubtopic, PTTopic.title)
            .join(PTTopic, PTTopic.id == PTSubtopic.topic_id)
            .where(
                or_(
                    PTSubtopic.id.in_(in_pool),
                    PTSubtopic.id.in_(in_steps),
                    PTSubtopic.lecture_slug.in_(worked),
                )
            )
            .order_by(PTTopic.sort_order, PTSubtopic.sort_order, PTSubtopic.id)
        )
    ).all()
    if not rows:
        return []

    wanted: set[str] = set()
    for sub, _ in rows:
        if sub.lecture_slug:
            wanted.add(sub.lecture_slug)
            related = RELATED_LECTURES.get(sub.lecture_slug)
            if related:
                wanted.add(related)
    recorded = (
        set((await session.execute(select(LCLecture.slug).where(LCLecture.slug.in_(wanted)))).scalars().all())
        if wanted
        else set()
    )
    return [
        LCLessonNote(
            path_slug=sub.slug,
            title=sub.title,
            topic_title=topic_title,
            summary=sub.summary or "",
            cues=_cues(sub.cues_json),
            template_code=sub.template_code or "",
            lecture_slug=lesson_lecture(sub.lecture_slug, recorded),
        )
        for sub, topic_title in rows
    ]
