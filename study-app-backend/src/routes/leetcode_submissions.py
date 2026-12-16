"""KojoCode submissions saved on the server: result, code and Kojo's feedback, so the
Submissions tab shows them on any device (spec-kojocode-submit-flow.md, Part B).

Its own module, without `from __future__ import annotations`: slowapi's limiter wrapper
hides module globals, so a rate-limited route with a string-annotated JSON body answers
422 (rules-gotchas). routes/leetcode.py uses the future import.
"""
import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_current_user
from src.limiter import limiter
from src.models.lc_sync import LCStruggleEvent, LCSubmission, LCTestRun
from src.models.user import User
from src.schemas.leetcode_schema import (
    LC_SUBMISSION_RESULT_MAX,
    LCSubmissionCreate,
    LCSubmissionCreated,
    LCSubmissionDetail,
    LCSubmissionSummary,
)
from src.services.account_safety_service import screen_user_input
from src.services.scoring_service import EVENT_FAILED_GRADE

router = APIRouter(prefix="/leetcode", tags=["leetcode"])

KEEP_PER_PROBLEM = 10
SCREEN_FEATURE = "leetcode_submission"


def _summary(row: LCSubmission) -> dict:
    return {
        "id": row.id,
        "test_run_id": row.test_run_id,
        "passed": row.passed,
        "verdict": row.verdict,
        "cases_passed": row.cases_passed,
        "cases_total": row.cases_total,
        "runtime_ms": row.runtime_ms,
        "elapsed_ms": row.elapsed_ms,
        "created_at": row.created_at,
        "has_feedback": bool(row.feedback),
    }


def _load_result(raw: str) -> dict:
    try:
        value = json.loads(raw)
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


@router.post("/submissions", response_model=LCSubmissionCreated)
@limiter.limit("30/minute")
async def create_submission(
    request: Request,
    response: Response,
    body: LCSubmissionCreate,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCSubmissionCreated:
    """Saves one Submit and writes the scorer's lc_test_runs row in the same transaction,
    then keeps only the newest KEEP_PER_PROBLEM submissions for this problem."""
    result = json.dumps(body.result)
    if len(result) > LC_SUBMISSION_RESULT_MAX:
        raise HTTPException(status_code=400, detail="That submission result is too large to save.")
    # GH #173: the code is stored now, and /grade sends it to Kojo. A submission must not
    # be lost, so a harmful hit is flagged but still saved (minors hits are refused).
    await screen_user_input(user, SCREEN_FEATURE, body.code, block_harmful=False)

    user_id = user.id
    run = LCTestRun(
        user_id=user_id,
        problem_slug=body.problem_slug,
        topic=body.topic,
        subtopic=body.subtopic,
        difficulty=body.difficulty,
        passed=body.passed,
    )
    session.add(run)
    # Same rule as /test-run: realism skips /grade, so it logs the failed-run signal here.
    if body.grade_skipped and not body.passed:
        session.add(
            LCStruggleEvent(
                user_id=user_id,
                topic=body.topic,
                subtopic=body.subtopic,
                event_type=EVENT_FAILED_GRADE,
                problem_slug=body.problem_slug,
            )
        )
    await session.flush()
    row = LCSubmission(
        user_id=user_id,
        problem_slug=body.problem_slug,
        test_run_id=run.id,
        passed=body.passed,
        verdict=body.verdict,
        cases_passed=body.cases_passed,
        cases_total=body.cases_total,
        runtime_ms=body.runtime_ms,
        elapsed_ms=body.elapsed_ms,
        result=result,
        code=body.code,
        language=body.language,
    )
    session.add(row)
    await session.flush()
    new_id = row.id

    stale = (
        await session.execute(
            select(LCSubmission.id)
            .where(LCSubmission.user_id == user_id, LCSubmission.problem_slug == body.problem_slug)
            .order_by(LCSubmission.created_at.desc(), LCSubmission.id.desc())
            .offset(KEEP_PER_PROBLEM)
        )
    ).scalars().all()
    if stale:
        await session.execute(delete(LCSubmission).where(LCSubmission.id.in_(stale)))
    await session.commit()
    return LCSubmissionCreated(id=new_id)


@router.get("/submissions/{slug}", response_model=list[LCSubmissionSummary])
async def list_submissions(
    slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> list[LCSubmissionSummary]:
    rows = (
        await session.execute(
            select(LCSubmission)
            .where(LCSubmission.user_id == user.id, LCSubmission.problem_slug == slug)
            .order_by(LCSubmission.created_at.desc(), LCSubmission.id.desc())
            .limit(KEEP_PER_PROBLEM)
        )
    ).scalars().all()
    return [LCSubmissionSummary(**_summary(row)) for row in rows]


@router.get("/submissions/{slug}/{submission_id}", response_model=LCSubmissionDetail)
async def get_submission(
    slug: str,
    submission_id: int,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> LCSubmissionDetail:
    row: Optional[LCSubmission] = (
        await session.execute(
            select(LCSubmission).where(
                LCSubmission.id == submission_id,
                LCSubmission.user_id == user.id,
                LCSubmission.problem_slug == slug,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Submission not found")
    return LCSubmissionDetail(
        **_summary(row),
        result=_load_result(row.result),
        code=row.code,
        language=row.language,
        feedback=row.feedback,
    )


async def save_submission_feedback(
    session: AsyncSession, user_id: int, submission_id: Optional[int], feedback: str
) -> None:
    """Writes Kojo's grade onto the user's own submission. A missing or foreign id is
    ignored: the grade text is still returned to the browser either way."""
    if submission_id is None:
        return
    await session.execute(
        update(LCSubmission)
        .where(LCSubmission.id == submission_id, LCSubmission.user_id == user_id)
        .values(feedback=feedback)
    )
