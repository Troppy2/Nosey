"""Pattern Trails routes (spec: .claude/plans/specs/spec-pattern-trails.md, section 5).

SECURITY: beta-only, enforced server-side at the router (rule 6j). Every LLM call
(Kojo's note on a gate pick, write-up grades, Kojo-made fight problems) goes through
the Kojo gate (rule 6i) and is rate limited.

RPG fights (spec-pattern-trails-rpg.md): the server decides hearts, rounds and XP;
the client posts what its runner saw. Fights are off on phones in the client only.

No `from __future__ import annotations` in this module: slowapi's limiter
wrapper hides the module globals, so FastAPI could not resolve a string-annotated
JSON body on the rate-limited pick route and would answer 422 (rules-gotchas).
"""
from typing import Awaitable, Optional, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_beta_user
from src.limiter import limiter
from src.models.user import User
from src.routes.kojo import _kojo_gate
from src.schemas.pattern_trails_schema import (
    PTEquipRequest,
    PTFightOut,
    PTFightSubmitRequest,
    PTFightSubmitResponse,
    PTGateAttemptOut,
    PTGateProblemOut,
    PTGateSolveRequest,
    PTGateSolveResponse,
    PTHelperUseRequest,
    PTHelperUseResponse,
    PTKojoAcceptRequest,
    PTKojoProblemOut,
    PTKojoProblemRequest,
    PTMapResponse,
    PTPathResponse,
    PTPickRequest,
    PTPickResponse,
    PTPlayerOut,
    PTRedoListResponse,
    PTRedoResultRequest,
    PTRedoResultResponse,
    PTRewardsOut,
    PTRoundWriteupResponse,
    PTStepResultRequest,
    PTStepResultResponse,
    PTWriteupRequest,
    PTWriteupResponse,
)
from src.services.account_safety_service import screen_user_input
from src.services.leetcode_service import LeetCodeService
from src.services.pattern_trails.reason_note import build_reason_prompt, write_reason_note
from src.services import lc_catalog
from src.services.pattern_trails.fight_service import FightService
from src.services.pattern_trails.service import PatternTrailService, TrailConflict
from src.services.pattern_trails.writeup_grade import build_writeup_prompt, grade_passes, grade_writeup
from src.utils.exceptions import LLMException, ResourceNotFoundException, StudyAppException
from src.utils.logger import get_logger
from src.utils.provider_policy import resolve_request_provider

logger = get_logger(__name__)

router = APIRouter(prefix="/pattern-trails", tags=["pattern-trails"], dependencies=[Depends(get_beta_user)])

NOTE_FEATURE = "kojo_trail_reason"
WRITEUP_FEATURE = "kojo_trail_writeup"
PROBLEM_FEATURE = "kojo_trail_problem"

T = TypeVar("T")


async def _run(work: Awaitable[T]) -> T:
    """Exception mapping per CLAUDE.md. Unexpected errors become an HTTPException
    so the CORS headers survive (rules-gotchas: CORS headers missing on 500s)."""
    try:
        return await work
    except HTTPException:
        raise
    except ResourceNotFoundException as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except TrailConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except StudyAppException as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Pattern Trails request failed")
        raise HTTPException(status_code=500, detail="Something went wrong on the trail. Try again.") from exc


# ── Map and paths ─────────────────────────────────────────────────────────────


@router.get("", response_model=PTMapResponse)
async def get_map(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTMapResponse:
    return await _run(PatternTrailService().get_map(session, user.id))


@router.get("/subtopics/{slug}", response_model=PTPathResponse)
async def get_path(
    slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTPathResponse:
    return await _run(PatternTrailService().get_path(session, user.id, slug))


@router.post("/subtopics/{slug}/lesson-watched", response_model=PTPathResponse)
async def lesson_watched(
    slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTPathResponse:
    return await _run(PatternTrailService().mark_lesson_watched(session, user.id, slug))


@router.post("/steps/{step_id}/result", response_model=PTStepResultResponse)
async def step_result(
    step_id: int,
    body: PTStepResultRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTStepResultResponse:
    return await _run(
        PatternTrailService().record_step_result(
            session,
            user.id,
            step_id,
            pass_number=body.pass_number,
            accepted=body.accepted,
            seconds=body.seconds,
            tz_offset_minutes=body.tz_offset_minutes,
        )
    )


@router.post("/steps/{step_id}/writeup", response_model=PTWriteupResponse)
@limiter.limit("10/minute")
async def step_writeup(
    request: Request,
    response: Response,
    step_id: int,
    body: PTWriteupRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTWriteupResponse:
    """Kojo grades the write-up of a solve that passed its tests in time. Every part
    must be sound for Kojo to walk; one retry, then a redo. If Kojo cannot grade
    (limits, provider down), the tests carry the step."""
    service = PatternTrailService()
    step = await _run(service.pending_writeup(session, user.id, step_id))
    written = "\n".join([body.approach, body.how_it_works, body.complexity, body.thought_process])
    # GH #173: typed text is screened before it reaches any AI model, the code included
    # (its comments and strings are free text that Kojo reads too).
    await screen_user_input(user, WRITEUP_FEATURE, written, body.code)

    grade = None
    if user.age is None or user.age >= 15:  # same age floor as Kojo chat
        try:
            slot = await _kojo_gate(session, user, WRITEUP_FEATURE)
        except HTTPException as exc:
            logger.info("Pattern Trails write-up grade skipped by the Kojo gate: %s", exc.detail)
            slot = None
        if slot is not None:
            try:
                # No transaction held across the LLM call (GH #169).
                await session.commit()
                entry = lc_catalog.get(step.problem_slug)
                grade = await grade_writeup(
                    build_writeup_prompt(
                        problem_title=entry.title if entry else step.problem_slug,
                        code=body.code,
                        approach=body.approach,
                        how_it_works=body.how_it_works,
                        complexity=body.complexity,
                        thought_process=body.thought_process,
                    )
                )
            finally:
                slot.release()

    ok = None if grade is None else grade_passes(grade)
    result, tries_left = await _run(
        service.record_step_writeup(session, user.id, step_id, ok=ok, tz_offset_minutes=body.tz_offset_minutes)
    )
    return PTWriteupResponse(grade=grade, tries_left=tries_left, result=result)


# ── Redos ─────────────────────────────────────────────────────────────────────


@router.get("/redos", response_model=PTRedoListResponse)
async def list_redos(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTRedoListResponse:
    return await _run(PatternTrailService().list_redos(session, user.id))


@router.post("/redos/{redo_id}/result", response_model=PTRedoResultResponse)
async def redo_result(
    redo_id: int,
    body: PTRedoResultRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTRedoResultResponse:
    return await _run(
        PatternTrailService().record_redo_result(
            session, user.id, redo_id, accepted=body.accepted, seconds=body.seconds
        )
    )


# ── Topic gate ────────────────────────────────────────────────────────────────


@router.post("/gates/{topic_slug}/start", response_model=PTGateAttemptOut)
async def start_gate(
    topic_slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTGateAttemptOut:
    return await _run(PatternTrailService().start_gate(session, user.id, topic_slug))


@router.get("/gates/attempts/{attempt_id}", response_model=PTGateAttemptOut)
async def get_attempt(
    attempt_id: int,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTGateAttemptOut:
    return await _run(PatternTrailService().get_attempt(session, user.id, attempt_id))


@router.get("/gates/attempts/{attempt_id}/items/{item_id}/problem", response_model=PTGateProblemOut)
async def gate_problem(
    attempt_id: int,
    item_id: int,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTGateProblemOut:
    """The statement for one gate item. The problem slug, title and topic tags never
    leave the server, so the problem cannot give its pattern away."""
    item = await _run(PatternTrailService().gate_item(session, user.id, attempt_id, item_id))
    try:
        problem = await LeetCodeService().get_problem(item.problem_slug)
    except ResourceNotFoundException as exc:
        raise HTTPException(status_code=404, detail="Gate problem not found") from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to load this problem right now.") from exc
    return PTGateProblemOut(
        item_id=item.id,
        difficulty=item.difficulty,
        statement_text=item.statement_override,
        content_html=problem.content_html,
        examples=problem.examples,
        example_testcases=problem.example_testcases,
        python_snippet=problem.python_snippet,
    )


async def _kojo_note(session: AsyncSession, user: User, prompt: str) -> Optional[str]:
    """Kojo's note, or None. Never fails the pick: a Kojo limit (429), a missing
    device id or any provider failure just means no note."""
    try:
        slot = await _kojo_gate(session, user, NOTE_FEATURE)
    except HTTPException as exc:
        logger.info("Pattern Trails note skipped by the Kojo gate: %s", exc.detail)
        return None
    try:
        # End the gate's read transaction before the LLM call (Neon drops idle
        # in-transaction connections; rules-gotchas, GH #169).
        await session.commit()
        return await write_reason_note(prompt)
    finally:
        slot.release()


@router.post("/gates/attempts/{attempt_id}/pick", response_model=PTPickResponse)
@limiter.limit("20/minute")
async def pick(
    request: Request,
    response: Response,
    attempt_id: int,
    body: PTPickRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTPickResponse:
    reason = body.reason.strip()
    if not reason:
        raise HTTPException(status_code=400, detail="Write a few words on why.")
    # GH #173: typed text is screened before it reaches any AI model.
    await screen_user_input(user, NOTE_FEATURE, reason)

    service = PatternTrailService()
    attempt, item, picked, right, correct, rewards = await _run(
        service.record_pick(
            session, user.id, attempt_id, item_id=body.item_id, picked_key=body.picked_key, reason=reason
        )
    )

    note: Optional[str] = None
    if user.age is None or user.age >= 15:  # same age floor as Kojo chat
        note = await _kojo_note(
            session,
            user,
            build_reason_prompt(
                picked_title=picked.title, right_title=right.title, correct=correct, reason=reason, cue=item.cue
            ),
        )
    if note:
        try:
            await service.save_note(session, attempt_id, item.id, note)
        except Exception:
            # The note is still returned; only its stored copy is lost.
            logger.exception("Pattern Trails note could not be saved")
        for out in attempt.items:
            if out.id == item.id:
                out.kojo_note = note

    return PTPickResponse(
        item_id=item.id,
        correct=correct,
        right_pattern=right,
        cue=item.cue,
        kojo_note=note,
        attempt=attempt,
        rewards=rewards,
    )


@router.post("/gates/attempts/{attempt_id}/solve", response_model=PTGateSolveResponse)
async def gate_solve(
    attempt_id: int,
    body: PTGateSolveRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTGateSolveResponse:
    return await _run(
        PatternTrailService().record_gate_solve(
            session, user.id, attempt_id, item_id=body.item_id, accepted=body.accepted, seconds=body.seconds
        )
    )


# ── Fights (RPG) ──────────────────────────────────────────────────────────────


@router.post("/subtopics/{slug}/fight", response_model=PTFightOut)
async def start_fight(
    slug: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTFightOut:
    """Start the path's fight, or resume the open one (progress saves between rounds)."""
    return await _run(FightService().start(session, user.id, slug))


@router.get("/fights/{fight_id}", response_model=PTFightOut)
async def get_fight(
    fight_id: int,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTFightOut:
    return await _run(FightService().get(session, user.id, fight_id))


@router.post("/fights/{fight_id}/submit", response_model=PTFightSubmitResponse)
@limiter.limit("30/minute")
async def submit_round(
    request: Request,
    response: Response,
    fight_id: int,
    body: PTFightSubmitRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTFightSubmitResponse:
    return await _run(
        FightService().submit(
            session,
            user.id,
            fight_id,
            accepted=body.accepted,
            cases_passed=body.cases_passed,
            cases_total=body.cases_total,
            seconds=body.seconds,
            tz_offset_minutes=body.tz_offset_minutes,
        )
    )


@router.post("/fights/{fight_id}/kojo-problem", response_model=PTKojoProblemOut)
@limiter.limit("6/minute")
async def kojo_problem(
    request: Request,
    response: Response,
    fight_id: int,
    body: PTKojoProblemRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTKojoProblemOut:
    """Kojo writes one new problem in the path's pattern at the round's difficulty (a
    reskin of a real pool problem), with a reference solution. One LLM call, no loop.
    Nothing is saved here: the browser runs the reference against the tests
    (lib/verifyGeneratedProblem.ts) and posts .../kojo-problem/accept only if it passes."""
    sub, difficulty, seed, cues = await _run(
        FightService().kojo_request(session, user.id, fight_id, prefetch=body.prefetch)
    )
    entry = lc_catalog.get(seed) if seed else None
    slot = await _kojo_gate(session, user, PROBLEM_FEATURE)
    try:
        # No transaction held across the LLM call (GH #169).
        await session.commit()
        problem = await LeetCodeService().generate_daily_problem(
            topic=sub.title,
            subtopic=sub.title,
            target_difficulty=difficulty,
            seed_slug=seed,
            seed_title=entry.title if entry else "",
            provider=resolve_request_provider(user, None),
            cues=cues,
            with_reference=True,
        )
    except LLMException as exc:
        raise HTTPException(status_code=503, detail="Kojo couldn't write a problem right now.") from exc
    finally:
        slot.release()
    if not problem.reference_solution.strip() or len(problem.test_cases) < 2:
        raise HTTPException(status_code=503, detail="Kojo couldn't write a problem right now.")
    return PTKojoProblemOut(difficulty=difficulty, problem=problem)


@router.post("/fights/{fight_id}/kojo-problem/accept", response_model=PTFightOut)
@limiter.limit("10/minute")
async def accept_kojo_problem(
    request: Request,
    response: Response,
    fight_id: int,
    body: PTKojoAcceptRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTFightOut:
    problem = body.problem
    # GH #173: the problem text later reaches Kojo (write-up grading), so screen it.
    await screen_user_input(
        user,
        PROBLEM_FEATURE,
        problem.title,
        problem.description,
        problem.starter_code,
        *[f"{c.input_text}\n{c.output_text}\n{c.explanation_text or ''}" for c in problem.test_cases],
    )
    return await _run(
        FightService().kojo_accept(session, user.id, fight_id, difficulty=body.difficulty, problem=problem)
    )


@router.post("/fights/{fight_id}/reuse", response_model=PTFightOut)
async def reuse_real_problem(
    fight_id: int,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTFightOut:
    """Kojo's problem failed its own tests twice: the round meets a real one again."""
    return await _run(FightService().reuse_real(session, user.id, fight_id))


@router.post("/fights/{fight_id}/rounds/{round_index}/writeup", response_model=PTRoundWriteupResponse)
@limiter.limit("10/minute")
async def round_writeup(
    request: Request,
    response: Response,
    fight_id: int,
    round_index: int,
    body: PTWriteupRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTRoundWriteupResponse:
    """Optional write-up for a won round: bonus XP when Kojo passes it, never a gate."""
    service = FightService()
    won = await _run(service.writeup_round(session, user.id, fight_id, round_index))
    written = "\n".join([body.approach, body.how_it_works, body.complexity, body.thought_process])
    await screen_user_input(user, WRITEUP_FEATURE, written, body.code)

    grade = None
    if user.age is None or user.age >= 15:  # same age floor as Kojo chat
        slot = await _kojo_gate(session, user, WRITEUP_FEATURE)
        try:
            await session.commit()  # GH #169
            entry = lc_catalog.get(won.problem_slug)
            grade = await grade_writeup(
                build_writeup_prompt(
                    problem_title=entry.title if entry else won.problem_slug,
                    code=body.code,
                    approach=body.approach,
                    how_it_works=body.how_it_works,
                    complexity=body.complexity,
                    thought_process=body.thought_process,
                )
            )
        finally:
            slot.release()
    if grade is not None and grade_passes(grade):
        rewards = await _run(service.pay_writeup(session, user.id, won))
    else:
        rewards = PTRewardsOut()
    return PTRoundWriteupResponse(grade=grade, rewards=rewards)


# ── Player, helpers, cosmetics, characters ────────────────────────────────────


@router.get("/player", response_model=PTPlayerOut)
async def get_player(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTPlayerOut:
    """Level, XP, helpers and the whole registry catalog with unlock state."""
    return await _run(FightService().player_out(session, user.id))


@router.post("/helpers/{key}/use", response_model=PTHelperUseResponse)
async def use_helper(
    key: str,
    body: PTHelperUseRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTHelperUseResponse:
    return await _run(
        FightService().use_helper(
            session, user.id, key, fight_id=body.fight_id, redo_id=body.redo_id, gate_attempt_id=body.gate_attempt_id
        )
    )


@router.post("/cosmetics/{key}/equip", response_model=PTPlayerOut)
async def equip_cosmetic(
    key: str,
    body: PTEquipRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTPlayerOut:
    return await _run(FightService().equip(session, user.id, key, body.equipped))


@router.post("/characters/{key}/select", response_model=PTPlayerOut)
async def select_character(
    key: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> PTPlayerOut:
    return await _run(FightService().select_character(session, user.id, key))
