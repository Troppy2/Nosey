"""Lecture requests, from ask to answer.

Every asker has a row of their own, so each hears back. Rows with the same `normalized`
topic are one group: answering any row answers the whole group. Three callers answer:
create_lecture (matching topics close by themselves), the Admin page and the MCP tools.
"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.lc_sync import LCLecture, LCLectureRequest
from src.services.lecture_service import normalize_topic
from src.utils.exceptions import ResourceNotFoundException, ValidationException
from src.utils.time import utcnow_naive

PENDING, DONE, REJECTED = "pending", "done", "rejected"
ANSWERED = (DONE, REJECTED)


def lecture_keys(slug: str, title: str) -> set[str]:
    """The normalized topics this lecture surely answers: its title, the title without
    its bracketed part ("Union Find (Disjoint Set)"), and its slug. Deliberately strict:
    these close requests with nobody looking. Looser matches are an admin's call."""
    names = (title, re.sub(r"\([^)]*\)", " ", title), slug.replace("-", " "))
    return {key for key in map(normalize_topic, names) if key}


async def matching_lecture(session: AsyncSession, key: str) -> Optional[tuple[str, str]]:
    """(slug, title) of a recorded lecture that answers this normalized topic."""
    for slug, title in (await session.execute(select(LCLecture.slug, LCLecture.title))).all():
        if key in lecture_keys(slug, title):
            return slug, title
    return None


async def _group(session: AsyncSession, request_id: int) -> list[LCLectureRequest]:
    """Every pending ask for the same topic as this one (itself included, whatever its
    status, so an admin can correct an answer)."""
    row = await session.get(LCLectureRequest, request_id)
    if row is None:
        raise ResourceNotFoundException("Lecture request")
    others = (await session.execute(select(LCLectureRequest).where(
        LCLectureRequest.normalized == row.normalized,
        LCLectureRequest.status == PENDING,
        LCLectureRequest.id != row.id,
    ))).scalars().all()
    return [row, *others]


def _answer(rows: list[LCLectureRequest], status: str, *, lecture: Optional[str] = None, reason: Optional[str] = None) -> int:
    now = utcnow_naive()
    for row in rows:
        row.status, row.lecture_slug, row.reason = status, lecture, reason
        row.resolved_at, row.seen_at = now, None
    return len(rows)


async def fulfill(session: AsyncSession, request_id: int, lecture_slug: str) -> int:
    """Answer a topic with a recorded lecture. Returns how many askers were answered."""
    rows = await _group(session, request_id)
    if (await session.execute(select(LCLecture.id).where(LCLecture.slug == lecture_slug))).first() is None:
        raise ValidationException("Pick a lecture Kojo has already recorded.")
    return _answer(rows, DONE, lecture=lecture_slug)


async def decline(session: AsyncSession, request_id: int, reason: str) -> int:
    """Close a topic without a lecture. The askers read the reason."""
    reason = " ".join(reason.split())
    if not reason:
        raise ValidationException("Say why, so the people who asked know.")
    return _answer(await _group(session, request_id), REJECTED, reason=reason)


async def close_matching(session: AsyncSession, slug: str, title: str) -> int:
    """A lecture was just added: answer every open ask it covers."""
    rows = (await session.execute(select(LCLectureRequest).where(
        LCLectureRequest.status == PENDING, LCLectureRequest.normalized.in_(lecture_keys(slug, title)),
    ))).scalars().all()
    return _answer(list(rows), DONE, lecture=slug)


async def pending_groups(session: AsyncSession) -> list[dict]:
    """Open topics, the most asked first, then the longest waiting."""
    rows = (await session.execute(
        select(LCLectureRequest).where(LCLectureRequest.status == PENDING).order_by(LCLectureRequest.id).limit(500)
    )).scalars().all()
    groups: dict[str, dict] = {}
    for row in rows:
        group = groups.setdefault(row.normalized, {
            "request_id": row.id, "topic": row.topic, "asked_by": set(), "first_asked": row.created_at,
        })
        group["asked_by"].add(row.user_id)
    out = [{**g, "asked_by": len(g["asked_by"])} for g in groups.values()]
    return sorted(out, key=lambda g: (-g["asked_by"], g["first_asked"] or datetime.min))
