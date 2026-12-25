from __future__ import annotations

import hashlib
import json
import re
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import StreamingResponse
from typing import AsyncIterator
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_beta_user, get_current_user
from src.models.lc_sync import (
    LCActivityDate,
    LCBankProblem,
    LCCodeWorkspace,
    LCCustomProblem,
    LCDrillSchedule,
    LCPrepBank,
    LCProgress,
    LCProblemNote,
    LCSolutionArticle,
    LCStreakChallenge,
    LCStruggleEvent,
    LCTestRun,
    LCWalkthroughAudio,
)
from src.models.user import User
from src.routes.leetcode_submissions import save_submission_feedback
from src.schemas.leetcode_schema import (
    LCCustomProblemListResponse,
    LCLessonNote,
    LCCustomProblemResponse,
    LCBankAddProblemRequest,
    LCBankBulkAddRequest,
    LCBankCompletionRequest,
    LCBankCompletionResponse,
    LCCustomProblemSyncRequest,
    LCCustomTestCase,
    LCDailyProblemRequest,
    LCDrillAdvanceRequest,
    LCDrillBulkDeleteRequest,
    LCDrillBulkDeleteResponse,
    LCDrillCreateRequest,
    LCDrillScheduleResponse,
    LCGenerateCustomProblemRequest,
    LCGenerateCustomProblemsStreamRequest,
    LCGeneratedCustomProblem,
    LCPrepBankCreateRequest,
    LCPrepBankResponse,
    LCScoresResponse,
    LCStruggleEventRequest,
    LCTestRunRequest,
    LCTestRunSummary,
    LCNotesResponse,
    LCNotesSyncRequest,
    LCProgressResponse,
    LCProgressSyncRequest,
    LCSolveRequest,
    LCSolveResponse,
    LCReclassifyResponse,
    LCReskinRequestBase,
    LCSolutionArticleRequest,
    LCSolutionArticleResponse,
    LCWalkthroughAudioRequest,
    LCWalkthroughAudioResponse,
    LCWalkthroughRequest,
    LCWalkthroughResponse,
    LCSolutionCodeComment,
    LCStreakChallengeCompleteRequest,
    LCStreakChallengeCreateRequest,
    LCStreakChallengeResponse,
    LCWorkspaceResponse,
    LCWorkspacesResponse,
    LCWorkspaceSyncRequest,
    LeetCodeComplexityCheckRequest,
    LeetCodeComplexityCheckResponse,
    LeetCodeGradeRequest,
    LeetCodeGradeResponse,
    LeetCodeHintRequest,
    LeetCodeHintResponse,
    LeetCodeProblemResponse,
)
from src.services import solve_ledger
from src.services.lc_taxonomy import TOPIC_IDS
from src.services.leetcode_service import LeetCodeService
from src.services.pattern_trails.lessons import lessons_for_problem
from src.services.scoring_service import (
    EVENT_COMPLEXITY_MISS_MAJOR,
    EVENT_COMPLEXITY_MISS_MINOR,
    EVENT_DRILL_ADVANCED_2,
    EVENT_DRILL_ADVANCED_3,
    EVENT_DRILL_COMPLETED,
    EVENT_FAILED_GRADE,
    EVENT_HINT_USED,
    EVENT_SELF_RATED_BRUTAL,
    EVENT_SELF_RATED_EASY,
    EVENT_SELF_RATED_HARD,
    EVENT_SELF_RATED_MEDIUM,
    EVENT_SOLUTION_VIEWED,
    EVENT_TIMER_EXPIRY,
    SELF_RATED_EVENTS,
    ScoringService,
)

# Struggle-event types the client is allowed to POST directly. hint_used and
# failed_grade are inserted server-side by the hint/grade routes, so they are not
# in this set; anything outside it is rejected to keep the scorer's data clean.
_CLIENT_STRUGGLE_EVENTS = frozenset(
    {
        EVENT_TIMER_EXPIRY,
        EVENT_SOLUTION_VIEWED,
        EVENT_SELF_RATED_EASY,
        EVENT_SELF_RATED_MEDIUM,
        EVENT_SELF_RATED_HARD,
        EVENT_SELF_RATED_BRUTAL,
    }
)
from src.services.speech_service import record_lines
from src.services.audio_cache import touch
from src.utils.exceptions import LLMException, ResourceNotFoundException, ValidationException
from src.utils.logger import get_logger
from src.utils.provider_policy import resolve_request_provider
from src.services.account_safety_service import screen_user_input

logger = get_logger(__name__)

# Last-resort fallback only. The client normally picks the rescue problem (a random
# unsolved Medium/Hard from the verified + custom catalog) and sends it on create.
STREAK_CHALLENGE_FALLBACK_SLUG = "trapping-rain-water"

# SECURITY: beta-only feature, enforced server-side (see dependencies.get_beta_user).
# It is excluded from usage limits, so basic users must not be able to reach it.
router = APIRouter(prefix="/leetcode", tags=["leetcode"], dependencies=[Depends(get_beta_user)])


@router.get("/problems/{title_slug}/lessons", response_model=list[LCLessonNote])
async def list_problem_lessons(
    title_slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> list[LCLessonNote]:
    """Kojo's notes for every Pattern Trails path this problem belongs to, for the
    editor's Solutions tab. Read-only content, no LLM; empty when it is in no path."""
    return await lessons_for_problem(session, title_slug)


@router.get("/problems/{title_slug}", response_model=LeetCodeProblemResponse)
async def get_problem(
    title_slug: str,
    user: User = Depends(get_current_user),
) -> LeetCodeProblemResponse:
    try:
        return await LeetCodeService().get_problem(title_slug)
    except ResourceNotFoundException as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to load that LeetCode problem right now.") from exc


@router.post("/hint", response_model=LeetCodeHintResponse)
async def kojo_leetcode_hint(
    body: LeetCodeHintRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LeetCodeHintResponse:
    await screen_user_input(user, "leetcode_hint", body.message)
    try:
        result = await LeetCodeService().hint(
            title_slug=body.title_slug,
            title=body.title,
            user_message=body.message,
            user_code=body.user_code,
            provider=resolve_request_provider(user, body.provider),
            statement=body.statement,
        )
    except ResourceNotFoundException as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except LLMException as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    # Every hint call is a struggle signal, logged after the LLM call succeeds so a
    # failed hint request doesn't pollute the weakness scorer.
    session.add(
        LCStruggleEvent(
            user_id=user.id,
            topic=body.topic,
            subtopic=body.subtopic,
            event_type=EVENT_HINT_USED,
            problem_slug=body.title_slug,
        )
    )
    await session.commit()
    return result


@router.post("/grade", response_model=LeetCodeGradeResponse)
async def grade_leetcode_submission(
    body: LeetCodeGradeRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LeetCodeGradeResponse:
    user_id = user.id
    provider = resolve_request_provider(user, body.provider)
    # Neon drops idle-in-transaction connections: end the auth lookup's transaction
    # before the LLM call, and write afterwards in a fresh short one (rules-gotchas).
    await session.commit()
    try:
        result = await LeetCodeService().grade(
            title_slug=body.title_slug,
            title=body.title,
            user_code=body.user_code,
            test_results=body.test_results,
            all_passed=body.all_passed,
            provider=provider,
            statement=body.statement,
        )
    except ResourceNotFoundException as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except LLMException as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    # Saved on the submission here, not by the browser, so it lands even when the page
    # closed mid-grade and shows on every device.
    await save_submission_feedback(session, user_id, body.submission_id, result.feedback)
    # Only a failed grade is a struggle signal, not every grade call.
    if not body.all_passed:
        session.add(
            LCStruggleEvent(
                user_id=user_id,
                topic=body.topic,
                subtopic=body.subtopic,
                event_type=EVENT_FAILED_GRADE,
                problem_slug=body.title_slug,
            )
        )
    await session.commit()
    return result


@router.post("/complexity-check", response_model=LeetCodeComplexityCheckResponse)
async def check_leetcode_complexity(
    body: LeetCodeComplexityCheckRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LeetCodeComplexityCheckResponse:
    try:
        result, severity = await LeetCodeService().grade_complexity(
            title_slug=body.title_slug,
            title=body.title,
            user_code=body.user_code,
            time_claim=body.time_claim,
            time_reasoning=body.time_reasoning,
            space_claim=body.space_claim,
            space_reasoning=body.space_reasoning,
            provider=resolve_request_provider(user, body.provider),
            statement=body.statement,
        )
    except ResourceNotFoundException as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except LLMException as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    # A wrong complexity answer is a small weakness signal, graded by how far off the
    # user was. It is intentionally NOT wired to _maybe_auto_add_drill: getting Big-O
    # wrong on a solved problem is a nudge, not a reason to resurface the whole problem.
    miss_event = {
        "minor": EVENT_COMPLEXITY_MISS_MINOR,
        "major": EVENT_COMPLEXITY_MISS_MAJOR,
    }.get(severity)
    if miss_event is not None:
        session.add(
            LCStruggleEvent(
                user_id=user.id,
                topic=body.topic,
                subtopic=body.subtopic,
                event_type=miss_event,
                problem_slug=body.title_slug,
            )
        )
        await session.commit()
    return result


# ── Struggle events + weakness/improvement scorers ────────────────────────────
# Scoring logic itself lives in ScoringService (services/scoring_service.py); this
# section only owns event logging and the route wiring.


@router.post("/struggle-event", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def log_struggle_event(
    body: LCStruggleEventRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    if body.event_type not in _CLIENT_STRUGGLE_EVENTS:
        raise HTTPException(status_code=400, detail="Unknown struggle event type.")
    session.add(
        LCStruggleEvent(
            user_id=user.id,
            topic=body.topic,
            subtopic=body.subtopic,
            event_type=body.event_type,
            problem_slug=body.problem_slug,
        )
    )
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/self-ratings", response_model=dict[str, str])
async def list_self_ratings(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> dict[str, str]:
    """The newest "How hard was it?" answer per problem ({slug: easy|medium|hard|brutal}),
    so the rating chips show the current answer on any device. Matches the scorer, which
    counts only the newest rating per problem."""
    rows = await session.execute(
        select(LCStruggleEvent.problem_slug, LCStruggleEvent.event_type)
        .where(
            LCStruggleEvent.user_id == user.id,
            LCStruggleEvent.event_type.in_(SELF_RATED_EVENTS),
            LCStruggleEvent.problem_slug.is_not(None),
        )
        .order_by(LCStruggleEvent.occurred_at.asc(), LCStruggleEvent.id.asc())
    )
    return {slug: event_type.removeprefix("self_rated_") for slug, event_type in rows.all()}


@router.get("/test-runs/{slug}", response_model=list[LCTestRunSummary])
async def list_test_runs(
    slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> list[LCTestRunSummary]:
    rows = await session.execute(
        select(LCTestRun.id, LCTestRun.passed, LCTestRun.run_at)
        .where(LCTestRun.user_id == user.id, LCTestRun.problem_slug == slug)
        .order_by(LCTestRun.run_at.desc(), LCTestRun.id.desc())
        .limit(100)
    )
    return [LCTestRunSummary(**row) for row in rows.mappings()]


@router.post("/test-run", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def log_test_run(
    body: LCTestRunRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    """Logged each time the user runs their code (client-side pyodide run). Feeds the
    weakness grace period + success reduction and the improvement pass-rate trend."""
    session.add(
        LCTestRun(
            user_id=user.id,
            problem_slug=body.problem_slug,
            topic=body.topic,
            subtopic=body.subtopic,
            difficulty=body.difficulty,
            passed=body.passed,
        )
    )
    # Interview realism runs without a grade, so the failed-run struggle signal that
    # /grade would have logged is recorded here (same event, same weakness weight).
    if body.grade_skipped and not body.passed:
        session.add(
            LCStruggleEvent(
                user_id=user.id,
                topic=body.topic,
                subtopic=body.subtopic,
                event_type=EVENT_FAILED_GRADE,
                problem_slug=body.problem_slug,
            )
        )
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/weakness", response_model=LCScoresResponse)
async def get_weakness(
    sensitivity: str = "medium",
    bank_id: Optional[int] = None,
    reset_at: Optional[datetime] = None,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCScoresResponse:
    # How aggressively weakness is flagged, set from the KojoCode cog. Unknown values
    # fall back to the neutral tuning rather than erroring.
    if sensitivity not in ("low", "medium", "high"):
        sensitivity = "medium"
    # Bank scope: restrict weakness to that bank's own problems (global vs bank are
    # treated separately). The bank must belong to the caller.
    slug_scope: Optional[set[str]] = None
    if bank_id is not None:
        await _get_owned_bank(session, user.id, bank_id)
        slug_scope = set(await _bank_problem_slugs(session, bank_id))
    return await ScoringService().get_scores(
        session, user.id, sensitivity=sensitivity, slug_scope=slug_scope, reset_at=reset_at
    )


# ── Progress & activity sync ──────────────────────────────────────────────────

@router.get("/progress", response_model=LCProgressResponse)
async def get_lc_progress(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCProgressResponse:
    progress_rows = (
        await session.execute(select(LCProgress).where(LCProgress.user_id == user.id))
    ).scalars().all()
    date_rows = (
        await session.execute(select(LCActivityDate).where(LCActivityDate.user_id == user.id))
    ).scalars().all()
    return LCProgressResponse(
        progress={row.problem_slug: row.done for row in progress_rows},
        activity_dates=[row.activity_date for row in date_rows],
        activity_counts={row.activity_date: row.count for row in date_rows},
        solved_at={
            row.problem_slug: row.solved_at.isoformat()
            for row in progress_rows
            if row.solved_at
        },
    )


@router.put("/progress", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def sync_lc_progress(
    body: LCProgressSyncRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    existing_progress = {
        row.problem_slug: row
        for row in (
            await session.execute(select(LCProgress).where(LCProgress.user_id == user.id))
        ).scalars().all()
    }
    now = datetime.now(timezone.utc)
    for slug, done in body.progress.items():
        if slug in existing_progress:
            row = existing_progress[slug]
            # Stamp the first-solve time on the done->true transition; keep it across
            # later un-toggles so the completed-questions history is stable.
            if done and row.solved_at is None:
                row.solved_at = now
            row.done = done
        else:
            session.add(
                LCProgress(
                    user_id=user.id,
                    problem_slug=slug,
                    done=done,
                    solved_at=now if done else None,
                )
            )

    # The daily tally belongs to the solve ledger now (POST /leetcode/solves and the
    # server-side counters); a client-sent tally only seeds an account that has no
    # activity yet (a guest's local history on sign-up). Before 2026-11-28 the client's
    # max-merged tally plus the server's own +1s counted a trail round twice.
    has_activity = (
        await session.execute(select(LCActivityDate.id).where(LCActivityDate.user_id == user.id).limit(1))
    ).first() is not None
    if not has_activity:
        for date_str in dict.fromkeys(body.activity_dates):
            session.add(LCActivityDate(
                user_id=user.id, activity_date=date_str, count=max(1, body.activity_counts.get(date_str, 1)),
            ))

    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/solves", response_model=LCSolveResponse)
async def record_lc_solve(
    body: LCSolveRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCSolveResponse:
    """A problem passed in the editor counts once per local day, wherever it was passed
    (list, bank, drill pass, Pattern Trails). Repeats the same day return counted=False."""
    day = solve_ledger.local_day(body.tz_offset_minutes)
    counted = await solve_ledger.record_solve(session, user.id, solve_ledger.KIND_PROBLEM, body.problem_slug, day)
    await session.commit()
    return LCSolveResponse(counted=counted, day=day, today_count=await solve_ledger.day_count(session, user.id, day))


# ── Code workspace sync ───────────────────────────────────────────────────────

@router.get("/workspace/{problem_slug}", response_model=LCWorkspaceResponse)
async def get_lc_workspace(
    problem_slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCWorkspaceResponse:
    row = (
        await session.execute(
            select(LCCodeWorkspace).where(
                LCCodeWorkspace.user_id == user.id,
                LCCodeWorkspace.problem_slug == problem_slug,
            )
        )
    ).scalar_one_or_none()
    if not row:
        return LCWorkspaceResponse(workspace=None)
    try:
        workspace = json.loads(row.workspace_json)
    except Exception:
        workspace = None
    return LCWorkspaceResponse(workspace=workspace)


@router.get("/workspaces", response_model=LCWorkspacesResponse)
async def get_lc_workspaces(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCWorkspacesResponse:
    rows = (
        await session.execute(select(LCCodeWorkspace).where(LCCodeWorkspace.user_id == user.id))
    ).scalars().all()
    workspaces: dict = {}
    for row in rows:
        try:
            workspaces[row.problem_slug] = json.loads(row.workspace_json)
        except Exception:
            pass
    return LCWorkspacesResponse(workspaces=workspaces)


async def _save_problem_row(session: AsyncSession, model, user_id: int, problem_slug: str, **values) -> None:
    """Create or overwrite the user's one row for a problem. Two saves can race on the
    first write (two tabs, or a quick double save): the loser updates the winner's row."""
    change = update(model).where(model.user_id == user_id, model.problem_slug == problem_slug).values(**values)
    if (await session.execute(change)).rowcount == 0:
        session.add(model(user_id=user_id, problem_slug=problem_slug, **values))
        try:
            await session.flush()
        except IntegrityError:
            await session.rollback()
            await session.execute(change)
    await session.commit()


@router.put("/workspace/{problem_slug}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def sync_lc_workspace(
    problem_slug: str,
    body: LCWorkspaceSyncRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    await _save_problem_row(session, LCCodeWorkspace, user.id, problem_slug, workspace_json=json.dumps(body.workspace))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── Problem notes sync ────────────────────────────────────────────────────────

@router.get("/notes/{problem_slug}", response_model=LCNotesResponse)
async def get_lc_notes(
    problem_slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCNotesResponse:
    row = (
        await session.execute(
            select(LCProblemNote).where(
                LCProblemNote.user_id == user.id,
                LCProblemNote.problem_slug == problem_slug,
            )
        )
    ).scalar_one_or_none()
    return LCNotesResponse(notes=row.notes if row else "")


@router.put("/notes/{problem_slug}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def sync_lc_notes(
    problem_slug: str,
    body: LCNotesSyncRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    await _save_problem_row(session, LCProblemNote, user.id, problem_slug, notes=body.notes)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── Custom (user-authored) problems ───────────────────────────────────────────

def _serialize_custom_problem(row: LCCustomProblem) -> LCCustomProblemResponse:
    try:
        raw_cases = json.loads(row.test_cases_json or "[]")
    except Exception:
        raw_cases = []
    test_cases = [
        LCCustomTestCase(
            input_text=str(item.get("input_text", "") or ""),
            output_text=str(item.get("output_text", "") or ""),
            explanation_text=(str(item["explanation_text"]) if item.get("explanation_text") else None),
        )
        for item in raw_cases
        if isinstance(item, dict)
    ]
    return LCCustomProblemResponse(
        slug=row.slug,
        title=row.title,
        topic=row.topic,
        subtopic=row.subtopic,
        difficulty=row.difficulty,
        description=row.description,
        url=row.url,
        starter_code=row.starter_code,
        test_cases=test_cases,
        is_archived=row.is_archived,
        source=row.source,
        daily_date=row.daily_date,
    )


def _validate_custom_slug(slug: str) -> None:
    if not slug.startswith("custom-") or len(slug) > 200 or len(slug) < 8:
        raise HTTPException(status_code=400, detail="Invalid custom problem id.")


@router.get("/custom-problems", response_model=LCCustomProblemListResponse)
async def list_custom_problems(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCCustomProblemListResponse:
    rows = (
        await session.execute(
            select(LCCustomProblem)
            .where(LCCustomProblem.user_id == user.id)
            .order_by(LCCustomProblem.created_at.asc())
        )
    ).scalars().all()
    return LCCustomProblemListResponse(problems=[_serialize_custom_problem(row) for row in rows])


@router.put("/custom-problems/{slug}", response_model=LCCustomProblemResponse)
async def upsert_custom_problem(
    slug: str,
    body: LCCustomProblemSyncRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCCustomProblemResponse:
    _validate_custom_slug(slug)
    test_cases_json = json.dumps([case.model_dump() for case in body.test_cases])
    row = (
        await session.execute(
            select(LCCustomProblem).where(
                LCCustomProblem.user_id == user.id,
                LCCustomProblem.slug == slug,
            )
        )
    ).scalar_one_or_none()
    if row:
        row.title = body.title
        row.topic = body.topic or "unknown"
        row.subtopic = (body.subtopic or "").strip() or None
        row.difficulty = body.normalized_difficulty()
        row.description = body.description
        row.url = body.url
        row.starter_code = body.starter_code
        row.test_cases_json = test_cases_json
        row.is_archived = body.is_archived
    else:
        row = LCCustomProblem(
            user_id=user.id,
            slug=slug,
            title=body.title,
            topic=body.topic or "unknown",
            subtopic=(body.subtopic or "").strip() or None,
            difficulty=body.normalized_difficulty(),
            description=body.description,
            url=body.url,
            starter_code=body.starter_code,
            test_cases_json=test_cases_json,
            is_archived=body.is_archived,
        )
        session.add(row)
    await session.commit()
    await session.refresh(row)
    return _serialize_custom_problem(row)


@router.delete("/custom-problems/{slug}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def delete_custom_problem(
    slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    _validate_custom_slug(slug)
    row = (
        await session.execute(
            select(LCCustomProblem).where(
                LCCustomProblem.user_id == user.id,
                LCCustomProblem.slug == slug,
            )
        )
    ).scalar_one_or_none()
    if row:
        await session.delete(row)
        await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _serialize_solution_article(row: LCSolutionArticle) -> LCSolutionArticleResponse:
    try:
        raw_comments = json.loads(row.code_comments_json or "[]")
    except Exception:
        raw_comments = []
    comments = [
        LCSolutionCodeComment(
            code=str(item.get("code", "") or ""),
            comment=str(item.get("comment", "") or ""),
        )
        for item in raw_comments
        if isinstance(item, dict)
    ]
    return LCSolutionArticleResponse(
        slug=row.problem_slug,
        approach_rank=row.approach_rank,
        title=row.title,
        approach_summary=row.approach_summary,
        solution_code=row.solution_code,
        code_comments=comments,
        time_complexity=row.time_complexity,
        space_complexity=row.space_complexity,
        complexity_explanation=row.complexity_explanation,
    )


@router.post("/custom-problems/{slug}/solution", response_model=LCSolutionArticleResponse)
async def get_custom_problem_solution(
    slug: str,
    body: LCSolutionArticleRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCSolutionArticleResponse:
    """Return the KojoCode solution (optimal approach) for a custom problem. Cached: if
    an article row already exists it is returned with no LLM call; otherwise it is
    generated once, persisted, and returned so it is never rebuilt."""
    _validate_custom_slug(slug)

    existing = (
        await session.execute(
            select(LCSolutionArticle).where(
                LCSolutionArticle.user_id == user.id,
                LCSolutionArticle.problem_slug == slug,
                LCSolutionArticle.approach_rank == 1,
            )
        )
    ).scalar_one_or_none()
    if existing:
        return _serialize_solution_article(existing)

    problem = (
        await session.execute(
            select(LCCustomProblem).where(
                LCCustomProblem.user_id == user.id,
                LCCustomProblem.slug == slug,
            )
        )
    ).scalar_one_or_none()
    if problem is None:
        raise HTTPException(status_code=404, detail="Custom problem not found.")

    try:
        article = await LeetCodeService().generate_solution_article(
            title=problem.title,
            statement=problem.description,
            starter_code=problem.starter_code,
            provider=resolve_request_provider(user, body.provider),
        )
    except LLMException as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    row = LCSolutionArticle(
        user_id=user.id,
        problem_slug=slug,
        approach_rank=1,
        title=str(article.get("title", "")),
        approach_summary=str(article.get("approach_summary", "")),
        solution_code=str(article.get("solution_code", "")),
        code_comments_json=json.dumps(article.get("code_comments", [])),
        time_complexity=str(article.get("time_complexity", "")),
        space_complexity=str(article.get("space_complexity", "")),
        complexity_explanation=str(article.get("complexity_explanation", "")),
    )
    session.add(row)
    try:
        await session.commit()
    except IntegrityError:
        # A concurrent request generated the same article first; return that one.
        await session.rollback()
        existing = (
            await session.execute(
                select(LCSolutionArticle).where(
                    LCSolutionArticle.user_id == user.id,
                    LCSolutionArticle.problem_slug == slug,
                    LCSolutionArticle.approach_rank == 1,
                )
            )
        ).scalar_one_or_none()
        if existing:
            return _serialize_solution_article(existing)
        raise
    await session.refresh(row)
    return _serialize_solution_article(row)


_WALKTHROUGH_SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,199}$")


@router.post("/walkthrough/{slug}", response_model=LCWalkthroughResponse)
async def get_solution_walkthrough(
    slug: str,
    body: LCWalkthroughRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCWalkthroughResponse:
    """Kojo's video-style walkthrough for a custom or official problem. Built once (two
    LLM calls: script, then sketch) and cached on the user's rank 1 solution article.
    An old article without a walkthrough is rebuilt here the first time it is opened."""
    if not _WALKTHROUGH_SLUG.match(slug):
        raise HTTPException(status_code=400, detail="Invalid problem id.")
    # The authored lesson supersedes older generated copies without deleting a
    # user's cached article or spending tokens to regenerate it.
    if slug == "partition-labels":
        from src.services.partition_labels_walkthrough import partition_labels_walkthrough
        from src.services.solution_walkthrough import code_text

        walk = partition_labels_walkthrough()
        return LCWalkthroughResponse(slug=slug, solution_code=code_text(walk), walkthrough=walk)
    row = (
        await session.execute(
            select(LCSolutionArticle).where(
                LCSolutionArticle.user_id == user.id,
                LCSolutionArticle.problem_slug == slug,
                LCSolutionArticle.approach_rank == 1,
            )
        )
    ).scalar_one_or_none()
    cached: Optional[dict] = None
    # An older script is recorded again once; it still plays if that fails.
    outdated: Optional[dict] = None
    if row is not None and row.walkthrough_json:
        from src.services.solution_walkthrough import is_usable, needs_new_script, needs_new_sketch, relayout

        try:
            cached = relayout(json.loads(row.walkthrough_json))
            if not is_usable(cached):
                cached = None
        except (ValueError, AttributeError, KeyError, TypeError):
            cached = None  # unreadable cache: rebuild below
        if cached is not None and needs_new_script(cached):
            outdated, cached = cached, None
        elif cached is not None and not needs_new_sketch(cached):
            return LCWalkthroughResponse(slug=slug, solution_code=row.solution_code, walkthrough=cached)

    if slug.startswith("custom-"):
        problem = (
            await session.execute(
                select(LCCustomProblem).where(LCCustomProblem.user_id == user.id, LCCustomProblem.slug == slug)
            )
        ).scalar_one_or_none()
        if problem is None:
            raise HTTPException(status_code=404, detail="Custom problem not found.")
        title, statement, starter = problem.title, problem.description, problem.starter_code
    else:
        title, statement, starter = body.title.strip(), body.statement.strip(), body.starter_code
        if not title or not statement:
            if cached is not None or outdated is not None:
                return LCWalkthroughResponse(slug=slug, solution_code=row.solution_code, walkthrough=cached or outdated)
            raise HTTPException(status_code=400, detail="Send the problem title and statement.")
        await screen_user_input(user, "leetcode_walkthrough", title, statement)

    if cached is not None:
        # Saved before Kojo planned the whiteboard: keep the script, redraw that chapter
        # once. The transaction closes first (Neon drops one left idle over an LLM call).
        row_id, solution_code = row.id, row.solution_code
        await session.commit()
        if await LeetCodeService().sketch_walkthrough(
            cached, title, statement, provider=resolve_request_provider(user, body.provider)
        ):
            await session.execute(
                update(LCSolutionArticle)
                .where(LCSolutionArticle.id == row_id)
                .values(walkthrough_json=json.dumps(cached))
            )
            await session.commit()
        return LCWalkthroughResponse(slug=slug, solution_code=solution_code, walkthrough=cached)

    old_code = row.solution_code if row is not None else ""
    await session.commit()  # no transaction left open over the LLM calls
    try:
        walk = await LeetCodeService().generate_walkthrough(
            title=title, statement=statement, starter_code=starter,
            provider=resolve_request_provider(user, body.provider),
        )
    except LLMException as exc:
        if outdated is not None:
            return LCWalkthroughResponse(slug=slug, solution_code=old_code, walkthrough=outdated)
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    from src.services.solution_walkthrough import code_text

    code = code_text(walk)
    optimal = walk["approaches"][-1] if walk["approaches"] else {}
    fields = dict(
        title=walk["title"][:300],
        approach_summary=str(optimal.get("idea", ""))[:4000],
        solution_code=code,
        code_comments_json=json.dumps([{"code": c["line"], "comment": c["say"]} for c in walk["code"] if c["say"]]),
        time_complexity=walk["time_complexity"][:60],
        space_complexity=walk["space_complexity"][:60],
        complexity_explanation=walk["complexity_say"],
        walkthrough_json=json.dumps(walk),
    )
    if row is None:
        row = LCSolutionArticle(user_id=user.id, problem_slug=slug, approach_rank=1, **fields)
        session.add(row)
    else:
        for key, value in fields.items():
            setattr(row, key, value)
    try:
        await session.commit()
    except IntegrityError:
        # A concurrent open built it first; the fresh result is still good to return.
        await session.rollback()
    return LCWalkthroughResponse(slug=slug, solution_code=code, walkthrough=walk)


# Lines recorded at once. Kokoro answers a line in about 1 to 3 seconds, so a
# 60-line walkthrough records in well under a minute without hammering the provider.
_AUDIO_CONCURRENCY = 4


@router.post("/walkthrough/{slug}/audio", response_model=LCWalkthroughAudioResponse)
async def record_walkthrough_audio(
    slug: str,
    body: LCWalkthroughAudioRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCWalkthroughAudioResponse:
    """Record every line of a walkthrough in ONE voice (no fallback voice), cache it,
    and return the clips. No slowapi limit here: this module uses postponed
    annotations, which break the decorator's body parsing. Cost is bounded by the
    beta gate, the 160 line cap and the cache. All or nothing: a line that fails after retries fails the
    recording, so playback never mixes a different voice in."""
    if not _WALKTHROUGH_SLUG.match(slug):
        raise HTTPException(status_code=400, detail="Invalid problem id.")
    lines_hash = hashlib.sha256("\n".join(body.lines).encode("utf-8")).hexdigest()
    key = (
        LCWalkthroughAudio.user_id == user.id,
        LCWalkthroughAudio.problem_slug == slug,
        LCWalkthroughAudio.voice == body.voice,
        LCWalkthroughAudio.lines_hash == lines_hash,
    )
    cached = (await session.execute(select(LCWalkthroughAudio).where(*key))).scalar_one_or_none()
    if cached is not None:
        await touch(session, cached)
        return LCWalkthroughAudioResponse(voice=body.voice, clips=json.loads(cached.clips_json))

    try:
        clips = await record_lines(body.lines, body.voice, _AUDIO_CONCURRENCY)
    except (LLMException, ValidationException) as exc:
        raise HTTPException(status_code=503, detail="Kojo couldn't record the audio right now. Try again, or use the browser voice.") from exc

    # Keep only the newest recording per problem and voice: an edited script replaces it.
    old = (
        await session.execute(
            select(LCWalkthroughAudio).where(
                LCWalkthroughAudio.user_id == user.id,
                LCWalkthroughAudio.problem_slug == slug,
                LCWalkthroughAudio.voice == body.voice,
            )
        )
    ).scalars().all()
    for row in old:
        await session.delete(row)
    session.add(LCWalkthroughAudio(user_id=user.id, problem_slug=slug, voice=body.voice,
                                   lines_hash=lines_hash, clips_json=json.dumps(clips)))
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()  # a parallel request saved the same recording
    return LCWalkthroughAudioResponse(voice=body.voice, clips=clips)


@router.post("/custom-problems/generate", response_model=LCGeneratedCustomProblem)
async def generate_custom_problem(
    body: LCGenerateCustomProblemRequest,
    user: User = Depends(get_current_user),
) -> LCGeneratedCustomProblem:
    await screen_user_input(user, "leetcode_custom", body.hint, body.code)
    if not body.code.strip() and not body.hint.strip():
        raise HTTPException(status_code=400, detail="Paste some code or describe the problem first.")
    try:
        return await LeetCodeService().generate_custom_problem(
            code=body.code,
            hint=body.hint,
            provider=resolve_request_provider(user, body.provider),
        )
    except LLMException as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event)}\n\n"


_SSE_HEADERS = {
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",  # disable proxy buffering so problems flush immediately
}


@router.post("/custom-problems/generate-stream")
async def generate_custom_problems_stream(
    body: LCGenerateCustomProblemsStreamRequest,
    user: User = Depends(get_current_user),
) -> StreamingResponse:
    """Generate up to 6 fresh problems in ONE streaming LLM call, emitting each problem
    as an SSE event the moment it finishes streaming so the UI can render them live.
    Errors are emitted as an "error" event (the stream itself stays 200), matching the
    Kojo chat stream contract."""
    await screen_user_input(user, "leetcode_custom", *body.topics)
    topics_text = ", ".join(t.strip() for t in body.topics if t.strip()) or "general coding interview"
    provider = resolve_request_provider(user, body.provider)

    async def event_stream() -> AsyncIterator[str]:
        emitted = 0
        try:
            async for problem in LeetCodeService().stream_custom_problems(
                topics_text=topics_text,
                difficulty=body.difficulty,
                count=body.count,
                provider=provider,
            ):
                emitted += 1
                yield _sse({"type": "problem", "problem": problem.model_dump()})
            yield _sse({"type": "done", "count": emitted})
        except LLMException as exc:
            yield _sse({"type": "error", "message": str(exc)})
        except Exception as exc:  # noqa: BLE001
            logger.warning("Custom-problems stream unexpected error: %s", exc)
            yield _sse({"type": "error", "message": "Kojo failed to generate problems. Try again."})

    return StreamingResponse(event_stream(), media_type="text/event-stream", headers=_SSE_HEADERS)


@router.post("/custom-problems/reclassify", response_model=LCReclassifyResponse)
async def reclassify_custom_problems(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCReclassifyResponse:
    """One-time "Regenerate topics" backfill (beta-gated in the UI): classify every
    active custom problem that either is missing a subtopic OR carries a topic that
    isn't a real catalog category, setting ONLY topic + subtopic (statements and test
    cases are never touched). Re-processing off-catalog topics lets the button correct
    rows an earlier, looser run mislabeled. Problems already tagged with a valid
    catalog topic AND a subtopic are skipped, so re-running is a cheap no-op."""
    rows = (
        await session.execute(
            select(LCCustomProblem).where(
                LCCustomProblem.user_id == user.id,
                LCCustomProblem.is_archived.is_(False),
                (LCCustomProblem.subtopic.is_(None))
                | (LCCustomProblem.subtopic == "")
                | (~LCCustomProblem.topic.in_(TOPIC_IDS)),
            )
        )
    ).scalars().all()
    if not rows:
        return LCReclassifyResponse(updated=0)

    payload = [
        {
            "slug": row.slug,
            "title": row.title,
            "description": row.description,
            "starter_code": row.starter_code,
        }
        for row in rows
    ]
    try:
        classified = await LeetCodeService().classify_custom_problems(
            payload, provider=resolve_request_provider(user, None)
        )
    except LLMException as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    updated = 0
    for row in rows:
        result = classified.get(row.slug)
        if not result:
            continue
        # classify_custom_problems already snapped these to the catalog (invalid values
        # come back empty), so only non-empty values are ever written. Never wipe a
        # good existing label with a blank the model failed to produce.
        topic = (result.get("topic") or "").strip()
        subtopic = (result.get("subtopic") or "").strip()
        changed = False
        if topic and topic != row.topic:
            row.topic = topic[:120]
            changed = True
        if subtopic and subtopic != (row.subtopic or ""):
            row.subtopic = subtopic[:120]
            changed = True
        if changed:
            updated += 1
    await session.commit()
    return LCReclassifyResponse(updated=updated)


# ── Daily KojoCode (beta-only) ────────────────────────────────────────────────

def _today_str() -> str:
    # Server-side calendar day (UTC) that the create-or-return lock keys on. GET and
    # POST use the same value, so a day's problem is consistent for both.
    return datetime.now(timezone.utc).date().isoformat()


async def _build_generated_problem(
    user: User,
    req: LCReskinRequestBase,
    *,
    source: str,
    slug_prefix: str,
    default_title: str,
    difficulty: Optional[str] = None,
    daily_date: Optional[str] = None,
) -> LCCustomProblem:
    """Reskin the client's catalog seed into a fresh problem row. Shared by the Daily
    KojoCode question and the Save My Streak rescue, which differ only in the slug
    prefix, the source tag, and whether the row is bound to a calendar day.

    Returns an unsaved row so the caller owns the transaction: the daily needs its own
    IntegrityError handling for the one-per-day unique index, and the rescue commits the
    problem and the challenge row together."""
    target_difficulty = difficulty or req.normalized_difficulty()
    try:
        generated = await LeetCodeService().generate_daily_problem(
            topic=req.topic or "unknown",
            subtopic=req.subtopic,
            target_difficulty=target_difficulty,
            seed_slug=req.seed_slug or "",
            seed_title=req.seed_title,
            # Same policy gate every other generation route goes through: a client
            # cannot name a provider its plan is not entitled to.
            provider=resolve_request_provider(user, req.provider),
        )
    except LLMException as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return LCCustomProblem(
        user_id=user.id,
        # Reuses the custom-problem plumbing (progress/workspace/notes/run/grade all
        # key on slug), so it must start with "custom-" like every other custom slug.
        slug=f"{slug_prefix}-{uuid.uuid4().hex}",
        title=generated.title or default_title,
        # Topic and difficulty are authoritative from the request, not the LLM: the
        # client owns the topic taxonomy and the backend owns the difficulty floor.
        topic=(req.topic or "unknown").strip()[:120] or "unknown",
        subtopic=(req.subtopic or "").strip()[:120] or None,
        difficulty=target_difficulty,
        description=generated.description,
        url="",
        starter_code=generated.starter_code,
        test_cases_json=json.dumps([case.model_dump() for case in generated.test_cases]),
        source=source,
        daily_date=daily_date,
    )


async def _find_today_daily(session: AsyncSession, user_id: int) -> Optional[LCCustomProblem]:
    return (
        await session.execute(
            select(LCCustomProblem).where(
                LCCustomProblem.user_id == user_id,
                LCCustomProblem.source == "daily_kojo",
                LCCustomProblem.daily_date == _today_str(),
            )
        )
    ).scalar_one_or_none()


@router.get("/daily", response_model=Optional[LCCustomProblemResponse])
async def get_daily_problem(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Optional[LCCustomProblemResponse]:
    row = await _find_today_daily(session, user.id)
    if not row:
        return None
    return _serialize_custom_problem(row)


@router.post("/daily", response_model=LCCustomProblemResponse, status_code=status.HTTP_201_CREATED)
async def create_daily_problem(
    body: LCDailyProblemRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCCustomProblemResponse:
    # Locked for the day: one Daily KojoCode problem per calendar day. A second press
    # just re-opens today's, mirroring the LCStreakChallenge create-or-return pattern.
    existing = await _find_today_daily(session, user.id)
    if existing:
        return _serialize_custom_problem(existing)

    row = await _build_generated_problem(
        user,
        body,
        source="daily_kojo",
        slug_prefix="custom-daily",
        default_title="Daily KojoCode Problem",
        daily_date=_today_str(),
    )
    session.add(row)
    try:
        await session.commit()
    except IntegrityError as exc:
        # A double-fired POST for the same day slips past the _find_today_daily check
        # above and trips the one-per-day unique index. Roll back and return the row the
        # other request already created, so the second press just re-opens today's.
        await session.rollback()
        existing = await _find_today_daily(session, user.id)
        if existing is None:
            raise HTTPException(status_code=503, detail="Couldn't save today's problem. Try again.") from exc
        return _serialize_custom_problem(existing)

    await session.refresh(row)
    return _serialize_custom_problem(row)


# ── Streak challenge (Save My Streak, beta-only) ──────────────────────────────

def _serialize_streak_challenge(
    row: LCStreakChallenge,
    problem: Optional[LCCustomProblem] = None,
) -> LCStreakChallengeResponse:
    return LCStreakChallengeResponse(
        id=row.id,
        problem_slug=row.problem_slug,
        expires_at=row.expires_at.isoformat() if row.expires_at else None,
        completed_at=row.completed_at.isoformat() if row.completed_at else None,
        created_at=row.created_at.isoformat(),
        problem=_serialize_custom_problem(problem) if problem else None,
    )


async def _find_rescue_problem(
    session: AsyncSession, user_id: int, slug: str
) -> Optional[LCCustomProblem]:
    """Resolve a challenge's slug to the generated problem behind it. Catalog slugs
    (the pre-generation fallback) have no row here, which is why this returns None
    rather than raising."""
    if not slug.startswith("custom-"):
        return None
    return (
        await session.execute(
            select(LCCustomProblem).where(
                LCCustomProblem.user_id == user_id,
                LCCustomProblem.slug == slug,
            )
        )
    ).scalar_one_or_none()


async def _build_rescue_problem(
    user: User, payload: LCStreakChallengeCreateRequest
) -> Optional[LCCustomProblem]:
    """Reskin the client's seed into a fresh rescue problem, the same generation the
    Daily KojoCode uses. Returns None only when there is no seed to reskin; a failed
    generation raises 503 from the shared builder so the card's button can retry, rather
    than locking the user into a catalog problem they can never regenerate.

    daily_date stays NULL: it drives the one-per-day unique index scoped to
    source = 'daily_kojo', and a rescue is not bound to a calendar day."""
    if not payload.seed_slug:
        return None
    return await _build_generated_problem(
        user,
        payload,
        source="streak_rescue",
        slug_prefix="custom-rescue",
        default_title="Streak Rescue Problem",
        # A rescue is a real test, so it never lands on the Easy a cold-start daily can
        # get. Enforced here rather than client-side so no caller can skip it.
        difficulty=_rescue_difficulty(payload),
    )


def _rescue_difficulty(payload: LCStreakChallengeCreateRequest) -> str:
    normalized = payload.normalized_difficulty()
    return "Medium" if normalized == "Easy" else normalized


@router.get("/streak-challenge", response_model=Optional[LCStreakChallengeResponse])
async def get_streak_challenge(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Optional[LCStreakChallengeResponse]:
    row = (
        await session.execute(
            select(LCStreakChallenge)
            .where(LCStreakChallenge.user_id == user.id)
            .order_by(LCStreakChallenge.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if not row:
        return None
    return _serialize_streak_challenge(row, await _find_rescue_problem(session, user.id, row.problem_slug))


@router.post("/streak-challenge", response_model=LCStreakChallengeResponse, status_code=status.HTTP_201_CREATED)
async def create_streak_challenge(
    payload: Optional[LCStreakChallengeCreateRequest] = None,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCStreakChallengeResponse:
    # Only one active (uncompleted) challenge at a time. The problem stays fixed while
    # this challenge is active, so a second press re-opens the same rescue instead of
    # burning another generation.
    existing = (
        await session.execute(
            select(LCStreakChallenge)
            .where(
                LCStreakChallenge.user_id == user.id,
                LCStreakChallenge.completed_at.is_(None),
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if existing:
        return _serialize_streak_challenge(
            existing, await _find_rescue_problem(session, user.id, existing.problem_slug)
        )

    # A failed generation raises 503 out of here, so the button can retry. The only way
    # problem comes back None is that the client had no seed to send.
    problem = await _build_rescue_problem(user, payload) if payload else None
    requested_slug = (payload.problem_slug or "").strip() if payload else ""
    row = LCStreakChallenge(
        user_id=user.id,
        problem_slug=problem.slug if problem else (requested_slug or STREAK_CHALLENGE_FALLBACK_SLUG),
        expires_at=None,
    )
    if problem:
        session.add(problem)
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return _serialize_streak_challenge(row, problem)


async def _bridge_streak_gap(session: AsyncSession, user_id: int, today_str: Optional[str]) -> None:
    """Fill in an activity row for every missed day between the user's streak and today,
    so the chain reads as unbroken again.

    This is what "saving the streak" actually means, and it lives here, in the same
    transaction that closes the challenge, so no client path can mark a rescue solved
    without it. The client bridges its local copy too, for an instant redraw; both
    converge because this only ever inserts days that are missing, making it safe to
    run before, after, or instead of the client's own bridge."""
    existing = set(
        (
            await session.execute(
                select(LCActivityDate.activity_date).where(LCActivityDate.user_id == user_id)
            )
        ).scalars().all()
    )

    # Timezones run up to a day ahead of UTC, so that is as far ahead of the server's own
    # day as a client is allowed to claim. Without the cap a wrong clock could backfill
    # an unbounded run of days.
    cap = datetime.now(timezone.utc).date() + timedelta(days=1)
    try:
        today = date.fromisoformat(today_str) if today_str else cap - timedelta(days=1)
    except ValueError:
        today = cap - timedelta(days=1)
    today = min(today, cap)

    days: set[date] = set()
    for value in existing:
        try:
            days.add(date.fromisoformat(value))
        except ValueError:
            continue  # a malformed stored key must not stop the bridge

    # Walk back over the unbroken run that ends on today to find where it starts. The
    # gap to close sits before that run, NOT before the most recent activity: by the
    # time this runs the client has usually already recorded today, so anchoring on the
    # latest stored day would find no gap and silently restore nothing.
    run_start = today
    while run_start - timedelta(days=1) in days:
        run_start -= timedelta(days=1)

    earlier = [day for day in days if day < run_start]
    # No earlier activity means there is no gap to bridge, only today to record.
    cursor = max(earlier) + timedelta(days=1) if earlier else today

    wanted: set[str] = set()
    while cursor <= today:
        wanted.add(cursor.isoformat())
        cursor += timedelta(days=1)
    wanted.add(today.isoformat())

    # Diff against what is already stored in one go. Adding a row per loop iteration
    # instead would re-insert a day the loop had just added, tripping the
    # (user_id, activity_date) unique constraint.
    for day in sorted(wanted - existing):
        session.add(LCActivityDate(user_id=user_id, activity_date=day, count=1))


@router.post("/streak-challenge/complete", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def complete_streak_challenge(
    body: Optional[LCStreakChallengeCompleteRequest] = None,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    row = (
        await session.execute(
            select(LCStreakChallenge)
            .where(
                LCStreakChallenge.user_id == user.id,
                LCStreakChallenge.completed_at.is_(None),
            )
            .order_by(LCStreakChallenge.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="No active streak challenge found.")
    row.completed_at = datetime.now(timezone.utc)
    await _bridge_streak_gap(session, user.id, body.today if body else None)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── Interview Prep Banks (beta-only) ──────────────────────────────────────────

async def _bank_problem_slugs(session: AsyncSession, bank_id: int) -> list[str]:
    rows = (
        await session.execute(
            select(LCBankProblem.problem_slug)
            .where(LCBankProblem.bank_id == bank_id)
            .order_by(LCBankProblem.added_at.asc())
        )
    ).scalars().all()
    return list(rows)


async def _bank_problem_rows(session: AsyncSession, bank_id: int) -> list[LCBankProblem]:
    return list(
        (
            await session.execute(
                select(LCBankProblem)
                .where(LCBankProblem.bank_id == bank_id)
                .order_by(LCBankProblem.added_at.asc(), LCBankProblem.id.asc())
            )
        ).scalars().all()
    )


async def _serialize_bank(session: AsyncSession, row: LCPrepBank) -> LCPrepBankResponse:
    problems = await _bank_problem_rows(session, row.id)
    return LCPrepBankResponse(
        id=row.id,
        name=row.name,
        target=row.target,
        is_active=row.is_active,
        problem_slugs=[p.problem_slug for p in problems],
        completed_slugs=[p.problem_slug for p in problems if p.completed_at is not None],
        added_at={p.problem_slug: p.added_at.isoformat() for p in problems if p.added_at is not None},
        created_at=row.created_at.isoformat(),
    )


async def _get_owned_bank(session: AsyncSession, user_id: int, bank_id: int) -> LCPrepBank:
    row = (
        await session.execute(
            select(LCPrepBank).where(LCPrepBank.id == bank_id, LCPrepBank.user_id == user_id)
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Prep bank not found.")
    return row


@router.get("/banks", response_model=list[LCPrepBankResponse])
async def list_prep_banks(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> list[LCPrepBankResponse]:
    rows = (
        await session.execute(
            select(LCPrepBank).where(LCPrepBank.user_id == user.id).order_by(LCPrepBank.created_at.asc())
        )
    ).scalars().all()
    return [await _serialize_bank(session, row) for row in rows]


@router.post("/banks", response_model=LCPrepBankResponse, status_code=status.HTTP_201_CREATED)
async def create_prep_bank(
    body: LCPrepBankCreateRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCPrepBankResponse:
    row = LCPrepBank(user_id=user.id, name=body.name, target=body.target, is_active=False)
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return await _serialize_bank(session, row)


@router.delete("/banks/{bank_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def delete_prep_bank(
    bank_id: int,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    row = await _get_owned_bank(session, user.id, bank_id)
    await session.delete(row)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/banks/{bank_id}/activate", response_model=LCPrepBankResponse)
async def activate_prep_bank(
    bank_id: int,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCPrepBankResponse:
    row = await _get_owned_bank(session, user.id, bank_id)
    # Only one active bank per user, enforced here (query-then-deactivate) rather than
    # a DB constraint, mirroring how the one active streak challenge is enforced.
    others = (
        await session.execute(
            select(LCPrepBank).where(
                LCPrepBank.user_id == user.id,
                LCPrepBank.id != bank_id,
                LCPrepBank.is_active.is_(True),
            )
        )
    ).scalars().all()
    for other in others:
        other.is_active = False
    row.is_active = True
    await session.commit()
    await session.refresh(row)
    return await _serialize_bank(session, row)


@router.post("/banks/{bank_id}/problems", response_model=LCPrepBankResponse, status_code=status.HTTP_201_CREATED)
async def add_bank_problem(
    bank_id: int,
    body: LCBankAddProblemRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCPrepBankResponse:
    row = await _get_owned_bank(session, user.id, bank_id)
    slug = body.problem_slug.strip()
    existing = (
        await session.execute(
            select(LCBankProblem).where(
                LCBankProblem.bank_id == bank_id,
                LCBankProblem.problem_slug == slug,
            )
        )
    ).scalar_one_or_none()
    if not existing and slug:
        session.add(LCBankProblem(bank_id=bank_id, problem_slug=slug))
        await session.commit()
    return await _serialize_bank(session, row)


@router.post(
    "/banks/{bank_id}/problems/bulk", response_model=LCPrepBankResponse, status_code=status.HTTP_201_CREATED
)
async def bulk_add_bank_problems(
    bank_id: int,
    body: LCBankBulkAddRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCPrepBankResponse:
    # Catalog-match import inverts direction: the frontend owns the catalog and
    # resolves free-pasted text to slugs itself, then batch-adds here. The backend
    # has no catalog to fuzzy-match against (see KOJOCODE_BACKEND_IMPLEMENTATION.md).
    row = await _get_owned_bank(session, user.id, bank_id)
    existing_slugs = set(await _bank_problem_slugs(session, bank_id))
    for raw_slug in body.slugs:
        slug = (raw_slug or "").strip()
        if slug and slug not in existing_slugs:
            session.add(LCBankProblem(bank_id=bank_id, problem_slug=slug))
            existing_slugs.add(slug)
    await session.commit()
    return await _serialize_bank(session, row)


@router.delete(
    "/banks/{bank_id}/problems/{slug}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response
)
async def remove_bank_problem(
    bank_id: int,
    slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    await _get_owned_bank(session, user.id, bank_id)
    existing = (
        await session.execute(
            select(LCBankProblem).where(
                LCBankProblem.bank_id == bank_id,
                LCBankProblem.problem_slug == slug,
            )
        )
    ).scalar_one_or_none()
    if existing:
        await session.delete(existing)
        await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/banks/completion/{slug}", response_model=LCBankCompletionResponse)
async def set_bank_completion(
    slug: str,
    body: LCBankCompletionRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCBankCompletionResponse:
    """Mark (or clear) a problem as solved in EVERY one of the user's banks that
    holds it. Called when the user marks a problem done or passes it, and when
    they undo that. Banks already in the requested state keep their timestamp."""
    rows = (
        await session.execute(
            select(LCBankProblem)
            .join(LCPrepBank, LCPrepBank.id == LCBankProblem.bank_id)
            .where(LCPrepBank.user_id == user.id, LCBankProblem.problem_slug == slug)
        )
    ).scalars().all()
    now = datetime.now(timezone.utc)
    changed_bank_ids: list[int] = []
    for row in rows:
        if body.done and row.completed_at is None:
            row.completed_at = now
            changed_bank_ids.append(row.bank_id)
        elif not body.done and row.completed_at is not None:
            row.completed_at = None
            changed_bank_ids.append(row.bank_id)
    await session.commit()
    banks = (
        await session.execute(select(LCPrepBank).where(LCPrepBank.id.in_(changed_bank_ids)))
    ).scalars().all() if changed_bank_ids else []
    return LCBankCompletionResponse(banks=[await _serialize_bank(session, bank) for bank in banks])


# ── 3-Pass Drill schedule (beta-only) ─────────────────────────────────────────

# Expanding intervals: pass 1 -> 2 waits at least 24h, pass 2 -> 3 waits a few days
# longer (72h), per the 3-Pass Spaced Repetition spec (todo-kojocode-rebuild.md 3h).
_DRILL_PASS_INTERVALS = {1: timedelta(hours=24), 2: timedelta(hours=72)}
_DRILL_ADVANCE_EVENT_TYPES = {2: EVENT_DRILL_ADVANCED_2, 3: EVENT_DRILL_ADVANCED_3}


def _serialize_drill(row: LCDrillSchedule) -> LCDrillScheduleResponse:
    return LCDrillScheduleResponse(
        id=row.id,
        problem_slug=row.problem_slug,
        current_pass=row.current_pass,
        next_due_at=row.next_due_at.isoformat(),
        added_from=row.added_from,
        completed_at=row.completed_at.isoformat() if row.completed_at else None,
    )


@router.get("/drills", response_model=list[LCDrillScheduleResponse])
async def list_drills(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> list[LCDrillScheduleResponse]:
    rows = (
        await session.execute(
            select(LCDrillSchedule)
            .where(LCDrillSchedule.user_id == user.id, LCDrillSchedule.completed_at.is_(None))
            .order_by(LCDrillSchedule.next_due_at.asc())
        )
    ).scalars().all()
    return [_serialize_drill(row) for row in rows]


@router.post("/drills", response_model=LCDrillScheduleResponse, status_code=status.HTTP_201_CREATED)
async def create_drill(
    body: LCDrillCreateRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCDrillScheduleResponse:
    # Create-or-return: lc_drill_schedule has UniqueConstraint(user_id, problem_slug),
    # one row per problem per user ever, so a repeat manual add just returns it.
    existing = (
        await session.execute(
            select(LCDrillSchedule).where(
                LCDrillSchedule.user_id == user.id,
                LCDrillSchedule.problem_slug == body.problem_slug,
            )
        )
    ).scalar_one_or_none()
    if existing:
        return _serialize_drill(existing)
    row = LCDrillSchedule(
        user_id=user.id,
        problem_slug=body.problem_slug,
        current_pass=1,
        next_due_at=datetime.now(timezone.utc),
        added_from="manual",
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return _serialize_drill(row)


@router.post("/drills/{slug}/advance", response_model=LCDrillScheduleResponse)
async def advance_drill(
    slug: str,
    body: Optional[LCDrillAdvanceRequest] = None,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCDrillScheduleResponse:
    row = (
        await session.execute(
            select(LCDrillSchedule).where(
                LCDrillSchedule.user_id == user.id,
                LCDrillSchedule.problem_slug == slug,
                LCDrillSchedule.completed_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="No open drill found for that problem.")

    if row.current_pass >= 3:
        row.completed_at = datetime.now(timezone.utc)
        event_type = EVENT_DRILL_COMPLETED
    else:
        row.next_due_at = datetime.now(timezone.utc) + _DRILL_PASS_INTERVALS[row.current_pass]
        row.current_pass += 1
        event_type = _DRILL_ADVANCE_EVENT_TYPES[row.current_pass]

    # Logged so the improvement scorer can see pass advancement and the weakness
    # scorer can reset the topic on pass-3 completion (lc_drill_schedule itself has
    # no topic column, so this is skipped when the caller doesn't send one).
    if body and body.topic:
        session.add(
            LCStruggleEvent(
                user_id=user.id,
                topic=body.topic,
                subtopic=body.subtopic,
                event_type=event_type,
                problem_slug=slug,
            )
        )

    await session.commit()
    await session.refresh(row)
    return _serialize_drill(row)


@router.post("/drills/{slug}/restart", response_model=LCDrillScheduleResponse)
async def restart_drill(
    slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCDrillScheduleResponse:
    # Re-run a drill from pass 1. Reuses the single existing row (honors the
    # UniqueConstraint(user_id, problem_slug)) rather than adding a second. The
    # frontend only offers this right after a pass-3 clear, so no state guard here.
    row = (
        await session.execute(
            select(LCDrillSchedule).where(
                LCDrillSchedule.user_id == user.id,
                LCDrillSchedule.problem_slug == slug,
            )
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="No drill found for that problem.")

    row.current_pass = 1
    row.completed_at = None
    row.next_due_at = datetime.now(timezone.utc)
    await session.commit()
    await session.refresh(row)
    return _serialize_drill(row)


@router.post("/drills/bulk-delete", response_model=LCDrillBulkDeleteResponse)
async def bulk_delete_drills(
    body: LCDrillBulkDeleteRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCDrillBulkDeleteResponse:
    """Remove several problems from the 3-Pass Drill at once. Scoped to the caller's
    rows; slugs that are not drills are ignored, so the count is what was removed."""
    rows = (
        await session.execute(
            select(LCDrillSchedule).where(
                LCDrillSchedule.user_id == user.id,
                LCDrillSchedule.problem_slug.in_(set(body.slugs)),
            )
        )
    ).scalars().all()
    for row in rows:
        await session.delete(row)
    await session.commit()
    return LCDrillBulkDeleteResponse(deleted=len(rows))


@router.delete("/drills/{slug}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def delete_drill(
    slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    """Remove a problem from the 3-Pass Drill entirely (any pass, open or completed).
    Idempotent: deleting a drill that isn't there still returns 204."""
    row = (
        await session.execute(
            select(LCDrillSchedule).where(
                LCDrillSchedule.user_id == user.id,
                LCDrillSchedule.problem_slug == slug,
            )
        )
    ).scalar_one_or_none()
    if row is not None:
        await session.delete(row)
        await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
