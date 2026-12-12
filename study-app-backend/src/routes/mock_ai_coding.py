"""The Assisted coding stage of a mock interview.

No `from __future__ import annotations` here: slowapi's limiter wrapper hides
module globals, so a string-annotated body would be read as a query parameter
(rules-gotchas, GH #138).
"""
import json
import random

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_beta_user, get_current_user
from src.limiter import limiter
from src.models.mock_interview import MockInterviewSession
from src.models.user import User
from src.routes.kojo import _kojo_gate
from src.routes.mock_interview import _load_session
from src.schemas.mock_ai_coding_schema import (
    AiCodingMessageRequest,
    AiCodingMessageResponse,
    AiCodingSubmitRequest,
    AiCodingSubmitResponse,
    AiCodingTaskResponse,
    AiCodingTestsResponse,
)
from src.services import ai_coding_service
from src.services.account_safety_service import screen_user_input
from src.services.llm_service import LLMService
from src.utils.exceptions import LLMException

router = APIRouter(prefix="/mock-interview", tags=["mock-interview"], dependencies=[Depends(get_beta_user)])
FEATURE = "kojo_mock_ai"


async def _used_task_ids(db: AsyncSession, user_id: int, session_id: int) -> set[str]:
    raws = (
        await db.execute(
            select(MockInterviewSession.aicoding_task).where(
                MockInterviewSession.user_id == user_id,
                MockInterviewSession.id != session_id,
                MockInterviewSession.aicoding_task.is_not(None),
            )
        )
    ).scalars().all()
    ids = set()
    for raw in raws:
        try:
            ids.add(json.loads(raw)["id"])
        except (ValueError, KeyError, TypeError):
            continue
    return ids


async def _ensure_task(row: MockInterviewSession, db: AsyncSession) -> dict:
    if row.aicoding_task:
        return ai_coding_service.public(json.loads(row.aicoding_task))
    used = await _used_task_ids(db, row.user_id, row.id)
    picked = ai_coding_service.pick_task(used, random.Random())
    pub = ai_coding_service.public(picked)
    row.aicoding_task = json.dumps(pub)
    await db.commit()
    return pub


@router.post("/{session_id}/aicoding/task", response_model=AiCodingTaskResponse)
async def get_or_pick_task(
    session_id: int,
    db: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
):
    row = await _load_session(session_id, user, db)
    return await _ensure_task(row, db)


def _typed(body) -> list[str]:
    """Everything the client sends that reaches the model, forged assistant turns included."""
    return [t.content for t in body.history] + [s for f in body.files for s in (f.name, f.content)]


def _assistant_prompt(task: dict, body: AiCodingMessageRequest) -> str:
    files_txt = "\n\n".join(f"### {f.name}\n```python\n{f.content}\n```" for f in body.files)
    hist_txt = "\n".join(f"{t.role}: {t.content}" for t in body.history[-20:])
    return (
        "You are a coding assistant helping a candidate during a coding task. "
        "Be concise and practical. You may suggest code or point out issues.\n\n"
        f"Task: {task.get('title', '')}\nBrief: {task.get('brief', '')}\n\n"
        f"Current files:\n{files_txt}\n\n"
        f"Conversation:\n{hist_txt}\nuser: {body.message}\nassistant:"
    )


@router.post("/{session_id}/aicoding/message", response_model=AiCodingMessageResponse)
@limiter.limit("30/minute")
async def send_message(
    request: Request,
    session_id: int,
    body: AiCodingMessageRequest,
    db: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
):
    row = await _load_session(session_id, user, db)
    task = await _ensure_task(row, db)
    await screen_user_input(user, FEATURE, body.message, *_typed(body))
    slot = await _kojo_gate(db, user, FEATURE)
    try:
        reply = await LLMService().call_kojo(_assistant_prompt(task, body))
        return AiCodingMessageResponse(reply=reply)
    finally:
        slot.release()


def _full_task_for(task_id: str) -> dict:
    for t in ai_coding_service.load_bank():
        if t["id"] == task_id:
            return t
    raise HTTPException(status_code=404, detail="Task not found")


@router.post("/{session_id}/aicoding/tests", response_model=AiCodingTestsResponse)
async def get_hidden_tests(
    session_id: int,
    db: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
):
    row = await _load_session(session_id, user, db)
    task = await _ensure_task(row, db)
    full = _full_task_for(task["id"])
    return AiCodingTestsResponse(tests=full["tests"])


def _grading_prompt(full_task: dict, body: AiCodingSubmitRequest) -> str:
    files_txt = "\n\n".join(f"### {f.name}\n```python\n{f.content}\n```" for f in body.files)
    hist_txt = "\n".join(f"{t.role}: {t.content}" for t in body.history[-40:])
    return (
        "Grade this AI-assisted coding interview round. Return JSON only with keys: "
        "verdict (strong|pass|borderline|needs_work), summary (string), and rows "
        "(list of 6 objects with id in [understanding, directing, verifying, code_quality, testing, communication], "
        "verdict in [strong, pass, borderline, needs_work], note).\n\n"
        f"Task: {full_task['title']}\nGrader notes: {full_task['notes']}\n"
        f"Tests passed: {body.tests_passed}/{body.tests_total} (time_up={body.time_up})\n\n"
        f"Final files:\n{files_txt}\n\nConversation:\n{hist_txt}"
    )


@router.post("/{session_id}/aicoding/submit", response_model=AiCodingSubmitResponse)
async def submit_round(
    session_id: int,
    body: AiCodingSubmitRequest,
    db: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
):
    row = await _load_session(session_id, user, db)
    task = await _ensure_task(row, db)
    full = _full_task_for(task["id"])
    # A finished round must not be lost to a "harmful" hit: it is flagged, not refused.
    await screen_user_input(user, FEATURE, *_typed(body), block_harmful=False)
    slot = await _kojo_gate(db, user, FEATURE)
    try:
        raw = await LLMService().complete_json_strongest(_grading_prompt(full, body))
        result = json.loads(raw)
        parsed = AiCodingSubmitResponse(**result)
    except (LLMException, ValueError, TypeError) as exc:
        raise HTTPException(status_code=503, detail="Grading unavailable") from exc
    finally:
        slot.release()
    row.aicoding_result = json.dumps(parsed.model_dump())
    await db.commit()
    return parsed
