from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import case, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_admin_user, get_current_user
from src.models.account_safety import ContentFlag
from src.models.user import User
from src.models.lc_sync import LCLecture
from src.services import lecture_requests
from src.services.account_safety_service import ban_user, unban_user
from src.utils.exceptions import ResourceNotFoundException, ValidationException
from src.utils.time import UtcDatetime, utcnow_naive
from src.repositories.survey_repository import SurveyRepository
from src.repositories.usage_event_repository import UsageEventRepository
from src.repositories.user_repository import UserRepository
from src.schemas.auth_schema import AdminTokenResponse
from src.schemas.survey_schema import AdminSurveysResponse, SurveyFeatureSummary, SurveyRecentRow
from src.services.auth_service import AuthService, ADMIN_TOKEN_TTL_SECONDS
from src.services.token_analytics_service import TokenAnalyticsService
from src.config import settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin", tags=["admin"])


class AdminUserRow(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: Optional[str]
    profile_picture_url: Optional[str]
    is_admin: bool
    is_beta: bool
    email_verified: bool
    created_at: str
    updated_at: str
    banned_at: Optional[str] = None
    ban_reason: Optional[str] = None

    @classmethod
    def from_user(cls, user: User) -> "AdminUserRow":
        return cls(
            banned_at=user.banned_at.isoformat() if user.banned_at else None,
            ban_reason=user.ban_reason,
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            profile_picture_url=user.profile_picture_url,
            is_admin=user.is_admin,
            is_beta=user.is_beta,
            email_verified=user.email_verified,
            created_at=user.created_at.isoformat(),
            updated_at=user.updated_at.isoformat(),
        )


class FeatureTiming(BaseModel):
    feature: str
    avg_ms: float
    call_count: int


class FeatureStat(BaseModel):
    feature: str
    call_count: int
    error_count: int
    avg_ms: float
    error_rate: float


class ProviderStat(BaseModel):
    provider: str
    call_count: int
    success_count: int
    error_count: int
    avg_ms: float
    success_rate: float


class DailyCount(BaseModel):
    date: str
    count: int


class ErrorBreakdownRow(BaseModel):
    error_type: str
    feature: str
    count: int


class AdminStatsResponse(BaseModel):
    total_users: int
    total_usage_events: int
    total_tokens_used: int
    active_users_7d: int
    feature_timings: list[FeatureTiming]
    feature_stats: list[FeatureStat]
    provider_stats: list[ProviderStat]
    daily_counts: list[DailyCount]
    error_breakdown: list[ErrorBreakdownRow]


class TokenBucketDTO(BaseModel):
    input_tokens: int
    output_tokens: int
    total_tokens: int
    cost_usd: float
    calls: int
    estimated_calls: int
    unpriced_calls: int


class TokenWeekDTO(TokenBucketDTO):
    week_start: str


class TokenFeatureDTO(TokenBucketDTO):
    feature: str


class TokenProviderDTO(TokenBucketDTO):
    provider: str


class TokenUsageReportResponse(BaseModel):
    weeks: list[TokenWeekDTO]
    this_week: TokenWeekDTO
    last_7_days: TokenBucketDTO
    by_feature: list[TokenFeatureDTO]
    by_provider: list[TokenProviderDTO]


@router.post("/authenticate", response_model=AdminTokenResponse)
async def admin_authenticate(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> AdminTokenResponse:
    if not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Access denied")
    if current_user.email.lower() not in settings.admin_emails:
        raise HTTPException(status_code=403, detail="Access denied")

    auth_service = AuthService()
    session_id = await auth_service.create_admin_session(current_user, session)
    admin_token = auth_service.generate_admin_jwt(current_user.id, session_id)

    return AdminTokenResponse(
        admin_token=admin_token,
        expires_in_seconds=ADMIN_TOKEN_TTL_SECONDS,
        session_id=session_id,
    )


@router.get("/stats", response_model=AdminStatsResponse)
async def get_admin_stats(
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> AdminStatsResponse:
    user_repo = UserRepository(session)
    usage_repo = UsageEventRepository(session)

    (
        total_users,
        total_events,
        total_tokens,
        feature_timings,
        feature_stats,
        provider_stats,
        daily_counts,
        active_users_7d,
        error_breakdown,
    ) = await _gather_stats(user_repo, usage_repo)

    return AdminStatsResponse(
        total_users=total_users,
        total_usage_events=total_events,
        total_tokens_used=total_tokens,
        active_users_7d=active_users_7d,
        feature_timings=[FeatureTiming(**ft) for ft in feature_timings],
        feature_stats=[FeatureStat(**fs) for fs in feature_stats],
        provider_stats=[ProviderStat(**ps) for ps in provider_stats],
        daily_counts=[DailyCount(**dc) for dc in daily_counts],
        error_breakdown=[ErrorBreakdownRow(**eb) for eb in error_breakdown],
    )


@router.get("/users", response_model=list[AdminUserRow])
async def list_all_users(
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> list[AdminUserRow]:
    user_repo = UserRepository(session)
    users = await user_repo.get_all_users()
    return [AdminUserRow.from_user(u) for u in users]


@router.get("/surveys", response_model=AdminSurveysResponse)
async def get_admin_surveys(
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> AdminSurveysResponse:
    survey_repo = SurveyRepository(session)
    summary = await survey_repo.get_summary()
    recent = await survey_repo.get_recent(limit=50)
    return AdminSurveysResponse(
        summary=[SurveyFeatureSummary(**row) for row in summary],
        recent=[SurveyRecentRow.model_validate(r) for r in recent],
    )


class SetBetaRequest(BaseModel):
    is_beta: bool


@router.patch("/users/{user_id}/beta", response_model=AdminUserRow)
async def set_user_beta(
    user_id: int,
    payload: SetBetaRequest,
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> AdminUserRow:
    user_repo = UserRepository(session)
    user = await user_repo.get_by_id(user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    await user_repo.set_beta(user, payload.is_beta)
    await session.commit()
    return AdminUserRow.from_user(user)


async def _gather_stats(user_repo: UserRepository, usage_repo: UsageEventRepository):
    import asyncio

    (
        total_users,
        total_events,
        total_tokens,
        feature_timings,
        feature_stats,
        provider_stats,
        daily_counts,
        active_users_7d,
        error_breakdown,
    ) = await asyncio.gather(
        user_repo.count_users(),
        usage_repo.get_total_events(),
        usage_repo.get_total_tokens(),
        usage_repo.get_avg_duration_by_feature(),
        usage_repo.get_feature_stats(),
        usage_repo.get_provider_stats(),
        usage_repo.get_daily_counts(days=14),
        usage_repo.get_active_users_count(days=7),
        usage_repo.get_error_breakdown(),
    )
    return (
        total_users,
        total_events,
        total_tokens,
        feature_timings,
        feature_stats,
        provider_stats,
        daily_counts,
        active_users_7d,
        error_breakdown,
    )


@router.get("/token-usage", response_model=TokenUsageReportResponse)
async def get_token_usage(
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> TokenUsageReportResponse:
    """Real provider token usage: 12 calendar weeks (Mon-Sun UTC) plus this
    week's split by feature and provider, with estimated USD cost."""
    report = await TokenAnalyticsService().weekly_report(session)
    return TokenUsageReportResponse(
        weeks=[TokenWeekDTO(**week) for week in report.weeks],
        this_week=TokenWeekDTO(**report.this_week),
        last_7_days=TokenBucketDTO(**report.last_7_days),
        by_feature=[TokenFeatureDTO(**row) for row in report.by_feature],
        by_provider=[TokenProviderDTO(**row) for row in report.by_provider],
    )


# ── Moderation: bans and the flag queue (GH #173) ────────────────────────────


class BanRequest(BaseModel):
    reason: str = Field(..., min_length=1, max_length=500)


@router.post("/users/{user_id}/ban", response_model=AdminUserRow)
async def ban_user_route(
    user_id: int,
    payload: BanRequest,
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> AdminUserRow:
    user = await UserRepository(session).get_by_id(user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_admin:
        raise HTTPException(status_code=400, detail="Admins cannot be banned.")
    if user.banned_at is None:
        await ban_user(session, user, reason=payload.reason.strip(), banned_by=admin_user.id)
    # Reviewing the user's open flags is part of the ban decision.
    await session.execute(
        update(ContentFlag)
        .where(ContentFlag.user_id == user.id, ContentFlag.reviewed_at.is_(None))
        .values(reviewed_at=utcnow_naive(), reviewed_by=admin_user.id, action="banned")
    )
    await session.commit()
    return AdminUserRow.from_user(user)


@router.post("/users/{user_id}/unban", response_model=AdminUserRow)
async def unban_user_route(
    user_id: int,
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> AdminUserRow:
    user = await UserRepository(session).get_by_id(user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    await unban_user(session, user)
    await session.commit()
    return AdminUserRow.from_user(user)


class ContentFlagRow(BaseModel):
    id: int
    # NULL when the account was deleted; the flag is kept for review.
    user_id: Optional[int]
    user_email: str
    user_banned: bool
    user_is_admin: bool
    feature: str
    severity: str
    categories: str
    score: float
    excerpt: str
    created_at: str
    reviewed_at: Optional[str]
    action: Optional[str]


class FlagQueueResponse(BaseModel):
    flags: list[ContentFlagRow]
    open_count: int


@router.get("/flags", response_model=FlagQueueResponse)
async def list_flags(
    status: str = "open",
    user_id: Optional[int] = None,
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> FlagQueueResponse:
    """Open flags (default) or all, newest and most severe first.

    Pass user_id for one account's full flag history: the context an admin
    needs before banning.
    """
    query = select(ContentFlag, User).outerjoin(User, User.id == ContentFlag.user_id)
    if user_id is not None:
        query = query.where(ContentFlag.user_id == user_id)
    elif status == "open":
        query = query.where(ContentFlag.reviewed_at.is_(None))
    severity_order = case(
        (ContentFlag.severity == "minors", 0), (ContentFlag.severity == "harmful", 1), else_=2
    )
    rows = (await session.execute(query.order_by(severity_order, ContentFlag.created_at.desc()).limit(200))).all()
    open_count = await session.scalar(
        select(func.count()).select_from(ContentFlag).where(ContentFlag.reviewed_at.is_(None))
    )
    return FlagQueueResponse(
        flags=[
            ContentFlagRow(
                id=flag.id,
                user_id=flag.user_id,
                user_email=user.email if user is not None else "(deleted account)",
                user_banned=user is not None and user.banned_at is not None,
                user_is_admin=user is not None and user.is_admin,
                feature=flag.feature,
                severity=flag.severity,
                categories=flag.categories,
                score=flag.score,
                excerpt=flag.excerpt,
                created_at=flag.created_at.isoformat(),
                reviewed_at=flag.reviewed_at.isoformat() if flag.reviewed_at else None,
                action=flag.action,
            )
            for flag, user in rows
        ],
        open_count=int(open_count or 0),
    )


@router.post("/flags/{flag_id}/dismiss")
async def dismiss_flag(
    flag_id: int,
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> dict[str, str]:
    flag = await session.get(ContentFlag, flag_id)
    if flag is None:
        raise HTTPException(status_code=404, detail="Flag not found")
    flag.reviewed_at = utcnow_naive()
    flag.reviewed_by = admin_user.id
    flag.action = "dismissed"
    await session.commit()
    return {"status": "dismissed"}


class LectureTopicRow(BaseModel):
    # Any one ask of the topic: answering it answers everyone who asked.
    request_id: int
    topic: str
    asked_by: int
    first_asked: UtcDatetime


class LectureChoice(BaseModel):
    slug: str
    title: str


class LectureQueueResponse(BaseModel):
    topics: list[LectureTopicRow]
    lectures: list[LectureChoice]


class LectureReadyIn(BaseModel):
    lecture_slug: str = Field(..., min_length=2, max_length=120)


class LectureDeclineIn(BaseModel):
    reason: str = Field(..., min_length=3, max_length=200)


class LectureAnsweredResponse(BaseModel):
    answered: int


@router.get("/lecture-requests", response_model=LectureQueueResponse)
async def list_lecture_topics(
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> LectureQueueResponse:
    """Topics people asked Kojo to teach that nobody answered yet, grouped by topic."""
    lectures = (await session.execute(select(LCLecture.slug, LCLecture.title).order_by(LCLecture.title))).all()
    return LectureQueueResponse(
        topics=[LectureTopicRow(**g) for g in await lecture_requests.pending_groups(session)],
        lectures=[LectureChoice(slug=slug, title=title) for slug, title in lectures],
    )


@router.post("/lecture-requests/{request_id}/ready", response_model=LectureAnsweredResponse)
async def answer_lecture_topic(
    request_id: int,
    body: LectureReadyIn,
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> LectureAnsweredResponse:
    try:
        answered = await lecture_requests.fulfill(session, request_id, body.lecture_slug)
    except ResourceNotFoundException as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValidationException as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await session.commit()
    return LectureAnsweredResponse(answered=answered)


@router.post("/lecture-requests/{request_id}/decline", response_model=LectureAnsweredResponse)
async def decline_lecture_topic(
    request_id: int,
    body: LectureDeclineIn,
    admin_user: User = Depends(get_admin_user),
    session: AsyncSession = Depends(get_session),
) -> LectureAnsweredResponse:
    try:
        answered = await lecture_requests.decline(session, request_id, body.reason)
    except ResourceNotFoundException as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValidationException as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await session.commit()
    return LectureAnsweredResponse(answered=answered)
