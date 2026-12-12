from __future__ import annotations

import base64
import binascii

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_beta_user, get_current_user
from src.models.user import User
from src.schemas.system_design_schema import (
    CLIENT_SUB_MODULES,
    SDDesignGradeRequest,
    SDDesignGradeResponse,
    SDDesignStateResponse,
    SDFlagRequest,
    SDProgressResponse,
    SDQuizGradeRequest,
    SDQuizGradeResponse,
    SDSubmissionResponse,
    SDSubmissionSaveRequest,
    SDSubModuleRequest,
)
from src.routes.kojo import _kojo_gate
from src.services.sd_custom_topic_service import SDCustomTopicService
from src.services.sd_design_service import SDDesignService, clean_sections
from src.services.system_design_quiz_service import SystemDesignQuizService
from src.services.system_design_service import SystemDesignService, validate_concept_id
from src.services.solve_ledger import client_tz_offset
from src.utils.exceptions import LLMException, ResourceNotFoundException, StudyAppException
from src.utils.logger import get_logger
from src.services.account_safety_service import screen_user_input

logger = get_logger(__name__)

# SECURITY: beta-only feature, enforced server-side (see dependencies.get_beta_user).
# It is excluded from usage limits, so basic users must not be able to reach it.
router = APIRouter(prefix="/system-design", tags=["system-design"], dependencies=[Depends(get_beta_user)])


def _http_error(exc: Exception, fallback: str) -> HTTPException:
    """Map service exceptions onto HTTP. Every handler funnels through this so an
    unhandled error still leaves as an HTTPException: raw 500s bypass
    CORSMiddleware and reach the browser without CORS headers or a detail field.
    """
    if isinstance(exc, HTTPException):
        return exc
    if isinstance(exc, ResourceNotFoundException):
        return HTTPException(status_code=404, detail=str(exc))
    if isinstance(exc, LLMException):
        return HTTPException(status_code=503, detail=str(exc))
    if isinstance(exc, StudyAppException):
        return HTTPException(status_code=400, detail=str(exc))
    logger.exception("Unhandled System Design error: %s", exc)
    return HTTPException(status_code=500, detail=fallback)


@router.get("/progress", response_model=SDProgressResponse)
async def get_sd_progress(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> SDProgressResponse:
    try:
        concepts = await SystemDesignService().get_progress(user.id, session)
    except Exception as exc:
        raise _http_error(exc, "Could not load your System Design progress.") from exc
    return SDProgressResponse(concepts=concepts)


@router.get("/custom-topics")
async def list_sd_custom_topics(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> list[dict]:
    """Topics an AI app wrote through the MCP connector, in the frontend Concept
    shape (ids "custom-<n>"), so the pages render them like bundled concepts."""
    try:
        return await SDCustomTopicService().concepts(user.id, session)
    except Exception as exc:
        raise _http_error(exc, "Could not load your topics.") from exc


@router.put(
    "/progress/{concept_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
async def mark_sd_sub_module(
    concept_id: str,
    body: SDSubModuleRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
    tz_offset: int = Depends(client_tz_offset),
) -> Response:
    # Only notes and video are the learner's word. visualizer and project are
    # earned by a passing run (the submission route) and quiz by a graded
    # attempt, so accepting them here would let a client self-award a concept.
    if body.sub_module not in CLIENT_SUB_MODULES:
        raise HTTPException(status_code=400, detail="That sub-module cannot be marked directly.")
    try:
        await SystemDesignService().mark_sub_module(
            user.id, concept_id, body.sub_module, body.done, session, tz_offset
        )
    except Exception as exc:
        raise _http_error(exc, "Could not save that progress change.") from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/submissions/{exercise_id}", response_model=SDSubmissionResponse)
async def get_sd_submission(
    exercise_id: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> SDSubmissionResponse:
    try:
        return await SystemDesignService().get_submission(user.id, exercise_id, session)
    except Exception as exc:
        raise _http_error(exc, "Could not load that exercise workspace.") from exc


@router.put(
    "/submissions/{exercise_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
async def save_sd_submission(
    exercise_id: str,
    body: SDSubmissionSaveRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
    tz_offset: int = Depends(client_tz_offset),
) -> Response:
    try:
        await SystemDesignService().save_submission(
            user.id, exercise_id, body.files, body.ran_passed, session, tz_offset
        )
    except Exception as exc:
        raise _http_error(exc, "Could not save your work.") from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/quiz/{concept_id}/grade", response_model=SDQuizGradeResponse)
async def grade_sd_quiz(
    concept_id: str,
    body: SDQuizGradeRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
    tz_offset: int = Depends(client_tz_offset),
) -> SDQuizGradeResponse:
    await screen_user_input(user, "system_design", body.notes, *(f.answer for f in body.frq), block_harmful=False)
    try:
        return await SystemDesignQuizService().grade(user.id, concept_id, body, session, tz_offset)
    except Exception as exc:
        raise _http_error(exc, "Could not grade that quiz.") from exc


@router.post(
    "/flags/{concept_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
async def flag_sd_module(
    concept_id: str,
    body: SDFlagRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> Response:
    """"Flag this": the learner reports something wrong in a module. Stored only,
    never sent to a model in-app, so it skips screen_user_input."""
    try:
        await SystemDesignService().flag(user.id, concept_id, body.part, body.note, session)
    except Exception as exc:
        raise _http_error(exc, "Could not send that flag.") from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


DESIGN_FEATURE = "kojo_sd_design"


def _check_png(image_b64: str | None) -> None:
    if image_b64 is None:
        return
    try:
        png = base64.b64decode(image_b64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="That drawing couldn't be read.")
    if not png.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(status_code=400, detail="That drawing couldn't be read.")


@router.get("/design/{concept_id}", response_model=SDDesignStateResponse)
async def get_sd_design(
    concept_id: str,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> SDDesignStateResponse:
    try:
        return await SDDesignService().state(user.id, concept_id, session)
    except Exception as exc:
        raise _http_error(exc, "Could not load your design.") from exc


@router.post("/design/{concept_id}/grade", response_model=SDDesignGradeResponse)
async def grade_sd_design(
    concept_id: str,
    body: SDDesignGradeRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
    tz_offset: int = Depends(client_tz_offset),
) -> SDDesignGradeResponse:
    """"Your design" on a case study: Kojo grades the doc (and the whiteboard,
    when sent) against the shared rubric. Spends Kojo tokens, so it goes through
    the Kojo gate (rule 6i) on top of the router's beta gate."""
    try:
        validate_concept_id(concept_id)
        sections = clean_sections(body.sections)
    except Exception as exc:
        raise _http_error(exc, "Could not read your design.") from exc
    _check_png(body.image_b64)
    await screen_user_input(user, "system_design", body.prompt, body.reference, *sections.values(), block_harmful=False)

    # Outside the try below so the gate's 429 reaches the client as is.
    slot = await _kojo_gate(session, user, DESIGN_FEATURE)
    try:
        return await SDDesignService().grade(user.id, concept_id, body, sections, session, tz_offset)
    except Exception as exc:
        raise _http_error(exc, "Could not grade that design.") from exc
    finally:
        slot.release()
