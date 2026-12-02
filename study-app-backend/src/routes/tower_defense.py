"""Tower Defense routes (spec: .claude/plans/specs/todo-tower-defense.md, section 0).

SECURITY: beta-only at the router, like Pattern Trails, whose XP ledger a run pays
into. No LLM calls here. Folder and character ownership is checked in the service
(404 for anything that is not the caller's).
"""
from typing import Awaitable, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_beta_user
from src.models.user import User
from src.schemas.tower_defense_schema import (
    TDCharacterIn,
    TDCharacterOut,
    TDCharacterSelect,
    TDEquipped,
    TDFolderSummary,
    TDProfileOut,
    TDRunCreate,
    TDRunSaved,
)
from src.services.solve_ledger import client_tz_offset
from src.services.tower_defense.service import TowerDefenseService
from src.utils.exceptions import ResourceNotFoundException, StudyAppException
from src.utils.logger import get_logger

logger = get_logger(__name__)

router = APIRouter(prefix="/tower-defense", tags=["tower-defense"], dependencies=[Depends(get_beta_user)])

T = TypeVar("T")


async def _run(work: Awaitable[T]) -> T:
    """Exception mapping per CLAUDE.md; unexpected errors become an HTTPException so
    the CORS headers survive (rules-gotchas)."""
    try:
        return await work
    except HTTPException:
        raise
    except ResourceNotFoundException as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except StudyAppException as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Tower Defense request failed")
        raise HTTPException(status_code=500, detail="Something went wrong. Try again.") from exc


@router.get("/profile", response_model=TDProfileOut)
async def get_profile(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
    tz_offset: int = Depends(client_tz_offset),
) -> TDProfileOut:
    return await _run(TowerDefenseService().profile(session, user.id, tz_offset))


@router.get("/folders/{folder_id}/runs", response_model=TDFolderSummary)
async def get_folder_runs(
    folder_id: int,
    limit: int = Query(10, ge=1, le=50),
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> TDFolderSummary:
    return await _run(TowerDefenseService().folder_summary(session, user.id, folder_id, limit))


@router.post("/folders/{folder_id}/runs", response_model=TDRunSaved, status_code=201)
async def save_run(
    folder_id: int,
    body: TDRunCreate,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
    tz_offset: int = Depends(client_tz_offset),
) -> TDRunSaved:
    return await _run(TowerDefenseService().save_run(session, user.id, folder_id, body, tz_offset))


@router.put("/equipped", response_model=TDEquipped)
async def set_equipped(
    body: TDEquipped,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> TDEquipped:
    return await _run(TowerDefenseService().set_equipped(session, user.id, body))


@router.put("/character", response_model=TDCharacterSelect)
async def select_character(
    body: TDCharacterSelect,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> TDCharacterSelect:
    chosen = await _run(TowerDefenseService().select_character(session, user.id, body.character_id))
    return TDCharacterSelect(character_id=chosen)


@router.post("/characters", response_model=TDCharacterOut, status_code=201)
async def create_character(
    body: TDCharacterIn,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> TDCharacterOut:
    return await _run(TowerDefenseService().create_character(session, user.id, body))


@router.put("/characters/{character_id}", response_model=TDCharacterOut)
async def update_character(
    character_id: int,
    body: TDCharacterIn,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> TDCharacterOut:
    return await _run(TowerDefenseService().update_character(session, user.id, character_id, body))


@router.delete("/characters/{character_id}", status_code=204)
async def delete_character(
    character_id: int,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_beta_user),
) -> Response:
    await _run(TowerDefenseService().delete_character(session, user.id, character_id))
    return Response(status_code=204)
