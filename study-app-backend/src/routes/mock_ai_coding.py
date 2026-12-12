"""The Assisted coding stage of a mock interview.

No `from __future__ import annotations` here: slowapi's limiter wrapper hides
module globals, so a string-annotated body would be read as a query parameter
(rules-gotchas, GH #138).
"""
import json
import random

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_beta_user, get_current_user
from src.models.mock_interview import MockInterviewSession
from src.models.user import User
from src.routes.mock_interview import _load_session
from src.schemas.mock_ai_coding_schema import AiCodingTaskResponse
from src.services import ai_coding_service

router = APIRouter(prefix="/mock-interview", tags=["mock-interview"], dependencies=[Depends(get_beta_user)])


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
