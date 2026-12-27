"""Kojo pattern lectures for KojoCode (see services/lecture_service.py).

Lectures are shared by every user and written by an admin's MCP connector, so these
routes never call Nosey's LLM. Users can read the catalog, play a lecture, record its
narration (shared per voice) and request a topic that does not exist yet.
"""
import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_beta_user
from src.models.lc_sync import LCLecture, LCLectureAudio, LCLectureRequest
from src.models.user import User
from src.schemas.leetcode_schema import LCWalkthroughAudioRequest, LCWalkthroughAudioResponse
from src.services import lc_catalog, lecture_requests
from src.services.account_safety_service import screen_user_input
from src.services.audio_cache import touch
from src.services.lecture_practice import practice_problems
from src.services.lecture_service import CATALOG, SLUG_RE, normalize_topic, relayout_lecture, spoken_lines
from src.services.speech_service import record_lines
from src.utils.exceptions import LLMException, ValidationException
from src.utils.time import UtcDatetime, utcnow_naive

router = APIRouter(prefix="/leetcode/lectures", tags=["lectures"], dependencies=[Depends(get_beta_user)])

REQUESTS_PER_DAY = 2
_AUDIO_CONCURRENCY = 4


class LectureSummary(BaseModel):
    slug: str
    title: str
    category: str
    summary: str
    problem_slug: str
    problem_title: str
    source: str  # curated | community
    ready: bool


class LectureRequestOut(BaseModel):
    id: int
    topic: str
    status: str  # pending | done | rejected
    lecture_slug: Optional[str]
    lecture_title: Optional[str] = None
    reason: Optional[str] = None
    created_at: UtcDatetime
    # Answered, and the asker has not opened the answer yet.
    unseen: bool = False


class LectureRequestsSeenIn(BaseModel):
    """The answers just opened: one request, or every ask a lecture answered."""
    request_id: Optional[int] = None
    lecture_slug: Optional[str] = Field(default=None, max_length=120)


class PracticeProblem(BaseModel):
    slug: str
    title: str
    difficulty: str


class LectureListResponse(BaseModel):
    lectures: list[LectureSummary]
    requests: list[LectureRequestOut]
    requests_left_today: int


class LectureResponse(BaseModel):
    slug: str
    title: str
    category: str
    summary: str
    problem_slug: str
    problem_title: str
    source: str
    lecture: dict
    practice: list[PracticeProblem] = []


class LectureRequestIn(BaseModel):
    topic: str = Field(..., min_length=2, max_length=120)
    category: Optional[str] = Field(default=None, max_length=60)
    # Ask even though a lecture with this name exists (it did not answer the question).
    anyway: bool = False


def _problem_title(slug: str) -> str:
    p = lc_catalog.get(slug)
    return p.title if p else slug.replace("-", " ").title()


async def _recorded(session: AsyncSession) -> list[tuple[str, str, str, str, str, str]]:
    """Every recorded lecture without its content: (slug, title, category, summary,
    problem_slug, source), curated ones in catalog order, then the rest by title."""
    order = {c.slug: i for i, c in enumerate(CATALOG)}
    rows = (await session.execute(select(
        LCLecture.slug, LCLecture.title, LCLecture.category, LCLecture.summary, LCLecture.problem_slug, LCLecture.source,
    ))).tuples().all()
    return sorted(rows, key=lambda r: (order.get(r[0], len(order)), r[1].lower()))


async def _request_out(session: AsyncSession, rows: list[LCLectureRequest]) -> list[LectureRequestOut]:
    slugs = {r.lecture_slug for r in rows if r.lecture_slug}
    titles = dict((await session.execute(
        select(LCLecture.slug, LCLecture.title).where(LCLecture.slug.in_(slugs))
    )).tuples().all()) if slugs else {}
    return [LectureRequestOut(
        id=r.id, topic=r.topic, status=r.status, lecture_slug=r.lecture_slug,
        lecture_title=titles.get(r.lecture_slug or ""), reason=r.reason, created_at=r.created_at,
        unseen=r.status in lecture_requests.ANSWERED and r.seen_at is None,
    ) for r in rows]


async def _requests_today(session: AsyncSession, user: User) -> int:
    since = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=1)
    return (await session.execute(
        select(func.count(LCLectureRequest.id)).where(
            LCLectureRequest.user_id == user.id, LCLectureRequest.created_at >= since
        )
    )).scalar_one()


@router.get("", response_model=LectureListResponse)
async def list_lectures(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> LectureListResponse:
    out = [LectureSummary(
        slug=slug, title=title, category=category, summary=summary, problem_slug=problem,
        problem_title=_problem_title(problem), source=source, ready=True,
    ) for slug, title, category, summary, problem, source in await _recorded(session)]
    recorded = {lecture.slug for lecture in out}
    out += [LectureSummary(
        slug=c.slug, title=c.title, category=c.category, summary="", problem_slug=c.problem_slug,
        problem_title=_problem_title(c.problem_slug), source="curated", ready=False,
    ) for c in CATALOG if c.slug not in recorded]
    mine = (await session.execute(
        select(LCLectureRequest).where(LCLectureRequest.user_id == user.id)
        .order_by(LCLectureRequest.id.desc()).limit(20)
    )).scalars().all()
    left = max(0, REQUESTS_PER_DAY - await _requests_today(session, user))
    return LectureListResponse(
        lectures=out,
        requests=await _request_out(session, list(mine)),
        requests_left_today=left,
    )


@router.post("/requests/seen", status_code=204, response_class=Response)
async def mark_requests_seen(
    body: LectureRequestsSeenIn,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> Response:
    """The user opened an answer to their request, so the Lectures page stops showing it on top."""
    if (body.request_id is None) == (body.lecture_slug is None):
        raise HTTPException(status_code=400, detail="Name one request or one lecture.")
    opened = (LCLectureRequest.id == body.request_id if body.request_id is not None
              else LCLectureRequest.lecture_slug == body.lecture_slug)
    await session.execute(
        update(LCLectureRequest)
        .where(opened, LCLectureRequest.user_id == user.id,
               LCLectureRequest.status.in_(lecture_requests.ANSWERED), LCLectureRequest.seen_at.is_(None))
        .values(seen_at=utcnow_naive())
    )
    await session.commit()
    return Response(status_code=204)


@router.get("/{slug}", response_model=LectureResponse)
async def get_lecture(slug: str, session: AsyncSession = Depends(get_session)) -> LectureResponse:
    if not SLUG_RE.match(slug):
        raise HTTPException(status_code=400, detail="Invalid lecture id.")
    row = (await session.execute(select(LCLecture).where(LCLecture.slug == slug))).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Kojo hasn't recorded this lecture yet.")
    return LectureResponse(
        slug=row.slug, title=row.title, category=row.category, summary=row.summary,
        problem_slug=row.problem_slug, problem_title=_problem_title(row.problem_slug),
        source=row.source, lecture=relayout_lecture(json.loads(row.lecture_json)),
        practice=[PracticeProblem(slug=p.slug, title=p.title, difficulty=p.difficulty)
                  for p in await practice_problems(session, row.slug, row.problem_slug)],
    )


@router.post("/requests", response_model=LectureRequestOut)
async def request_lecture(
    body: LectureRequestIn,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> LectureRequestOut:
    """Ask for a topic Kojo doesn't teach yet. Moderated, 2 a day. Everyone who asks gets
    a row of their own, so everyone hears back; asking again while it is open is free."""
    topic = " ".join(body.topic.split())
    await screen_user_input(user, "leetcode_lecture_request", topic)
    key = normalize_topic(topic)
    if not key:
        raise HTTPException(status_code=400, detail="Name a DSA topic, like 'segment tree' or 'KMP'.")
    if not body.anyway and (match := await lecture_requests.matching_lecture(session, key)):
        raise HTTPException(status_code=409, detail=f"Kojo already has a lecture on that: {match[1]}.")
    same = (await session.execute(select(LCLectureRequest).where(
        LCLectureRequest.user_id == user.id, LCLectureRequest.normalized == key,
        LCLectureRequest.status == lecture_requests.PENDING,
    ))).scalars().first()
    if same is not None:
        return (await _request_out(session, [same]))[0]
    if await _requests_today(session, user) >= REQUESTS_PER_DAY:
        raise HTTPException(status_code=429, detail=f"You can request {REQUESTS_PER_DAY} topics a day. Try again tomorrow.")
    row = LCLectureRequest(user_id=user.id, topic=topic, normalized=key, category=body.category, status=lecture_requests.PENDING)
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return (await _request_out(session, [row]))[0]


@router.post("/{slug}/audio", response_model=LCWalkthroughAudioResponse)
async def record_lecture_audio(
    slug: str,
    body: LCWalkthroughAudioRequest,
    session: AsyncSession = Depends(get_session),
) -> LCWalkthroughAudioResponse:
    """Record a lecture's narration in one voice and share it with every user. Only
    lines of a lecture that exists can be recorded, so this can't be used as free TTS."""
    if not SLUG_RE.match(slug):
        raise HTTPException(status_code=400, detail="Invalid lecture id.")
    row = (await session.execute(select(LCLecture).where(LCLecture.slug == slug))).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Kojo hasn't recorded this lecture yet.")
    # Only the lecture's full, exact set of spoken lines can be recorded: a subset or
    # foreign text is refused, so nobody can thrash the shared recording or use this
    # as free TTS. The cache key is the sorted canonical set, so line order never
    # forces a re-record, and clips are stored per line.
    canonical = sorted(spoken_lines(json.loads(row.lecture_json)))
    requested = [line.strip() for line in body.lines]
    if len(requested) != len(set(requested)) or sorted(requested) != canonical:
        raise HTTPException(status_code=400, detail="Those lines don't match this lecture. Reload and try again.")
    lines_hash = hashlib.sha256("\n".join(canonical).encode("utf-8")).hexdigest()
    cached = (await session.execute(select(LCLectureAudio).where(
        LCLectureAudio.lecture_slug == slug, LCLectureAudio.voice == body.voice, LCLectureAudio.lines_hash == lines_hash,
    ))).scalar_one_or_none()
    if cached is not None:
        by_line = json.loads(cached.clips_json)
        if isinstance(by_line, dict) and all(line in by_line for line in requested):
            await touch(session, cached)
            return LCWalkthroughAudioResponse(voice=body.voice, clips=[by_line[line] for line in requested])

    try:
        clips = await record_lines(canonical, body.voice, _AUDIO_CONCURRENCY)
    except (LLMException, ValidationException) as exc:
        raise HTTPException(status_code=503, detail="Kojo couldn't record the audio right now. Try again, or use the browser voice.") from exc
    by_line = dict(zip(canonical, clips))

    # Replace an older recording of this voice (the lecture was edited since).
    for old in (await session.execute(select(LCLectureAudio).where(
        LCLectureAudio.lecture_slug == slug, LCLectureAudio.voice == body.voice,
    ))).scalars().all():
        await session.delete(old)
    session.add(LCLectureAudio(lecture_slug=slug, voice=body.voice, lines_hash=lines_hash, clips_json=json.dumps(by_line)))
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
    return LCWalkthroughAudioResponse(voice=body.voice, clips=[by_line[line] for line in requested])
