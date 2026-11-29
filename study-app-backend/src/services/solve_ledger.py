"""The solve ledger: the one place that adds to the KojoCode daily tally.

What counts (user, 2026-11-28), each once per local day:
- a problem passed anywhere: the editor, a bank, a 3-pass drill pass, a Pattern Trails
  round or step (kind "problem", ref = slug; the same problem twice in a day counts once)
- a finished mock interview loop (kind "mock", ref = session id)
- a finished System Design topic, every sub-module done (kind "sd_topic", ref = concept id)

record_solve writes an lc_solve_events row and, only when that row is new, adds one to
lc_activity_dates for the day (creating it: the row also marks the day active for the
streak). Callers own the transaction; nothing here commits.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Header
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.lc_sync import LCActivityDate, LCSolveEvent

KIND_PROBLEM = "problem"
KIND_MOCK = "mock"
KIND_SD_TOPIC = "sd_topic"
KINDS = frozenset({KIND_PROBLEM, KIND_MOCK, KIND_SD_TOPIC})

# Real offsets run from UTC-12 to UTC+14; anything outside is a bad client value.
_MAX_OFFSET = 14 * 60


def clamp_offset(tz_offset_minutes: Optional[int]) -> int:
    """JS getTimezoneOffset() minutes (positive west of UTC), clamped to real zones."""
    try:
        value = int(tz_offset_minutes or 0)
    except (TypeError, ValueError):
        return 0
    return max(-_MAX_OFFSET, min(_MAX_OFFSET, value))


def client_tz_offset(x_tz_offset: Optional[str] = Header(default=None)) -> int:
    """Route dependency: the X-Tz-Offset header every api.ts request sends."""
    return clamp_offset(x_tz_offset)


def local_day(tz_offset_minutes: Optional[int], now: Optional[datetime] = None) -> str:
    """The user's local YYYY-MM-DD, the key lc_activity_dates uses."""
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return (now.astimezone(timezone.utc) - timedelta(minutes=clamp_offset(tz_offset_minutes))).strftime("%Y-%m-%d")


async def record_solve(session: AsyncSession, user_id: int, kind: str, ref: str, day: str) -> bool:
    """Count one solve. Returns False (and changes nothing) when it already counted today."""
    if kind not in KINDS:
        raise ValueError(f"unknown solve kind {kind!r}")
    ref = str(ref)[:200]
    seen = (
        await session.execute(
            select(LCSolveEvent.id).where(
                LCSolveEvent.user_id == user_id,
                LCSolveEvent.day == day,
                LCSolveEvent.kind == kind,
                LCSolveEvent.ref == ref,
            )
        )
    ).scalar_one_or_none()
    if seen is not None:
        return False
    # A fight's round win and the editor's own pass can land together: the unique key
    # decides (savepoint, so a lost race leaves the caller's transaction usable).
    try:
        async with session.begin_nested():
            session.add(LCSolveEvent(user_id=user_id, day=day, kind=kind, ref=ref))
            await session.flush()
    except IntegrityError:
        return False
    await _add_one(session, user_id, day)
    return True


async def _add_one(session: AsyncSession, user_id: int, day: str) -> None:
    """count = count + 1 in the database (no read-modify-write), creating the day's row."""
    bump = update(LCActivityDate).where(LCActivityDate.user_id == user_id, LCActivityDate.activity_date == day)
    if (await session.execute(bump.values(count=LCActivityDate.count + 1))).rowcount:
        return
    try:
        async with session.begin_nested():
            session.add(LCActivityDate(user_id=user_id, activity_date=day, count=1))
            await session.flush()
    except IntegrityError:
        await session.execute(bump.values(count=LCActivityDate.count + 1))


async def day_count(session: AsyncSession, user_id: int, day: str) -> int:
    row = (
        await session.execute(
            select(LCActivityDate.count).where(LCActivityDate.user_id == user_id, LCActivityDate.activity_date == day)
        )
    ).scalar_one_or_none()
    return int(row or 0)
