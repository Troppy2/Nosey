"""Scratch pad calculator: circle a calculation, Kojo reads it, code works it out.

No `from __future__ import annotations` in this module: slowapi's limiter
wrapper hides module globals, so a string-annotated body would be read as a
query parameter (rules-gotchas, GH #138).
"""
import base64
import binascii

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_current_user
from src.limiter import limiter
from src.models.user import User
from src.routes.kojo import _kojo_gate
from src.schemas.pad_calc_schema import PadCalcRequest, PadCalcResponse
from src.services.pad_calc import CalcError, evaluate
from src.services.pad_calc_reader import read_expression

router = APIRouter(prefix="/scratchpad", tags=["scratchpad"])

FEATURE = "kojo_calc"


def _evaluate(expr: str) -> PadCalcResponse:
    try:
        r = evaluate(expr)
    except CalcError as exc:
        return PadCalcResponse(ok=False, expression=expr, error=str(exc), error_kind=exc.kind)
    return PadCalcResponse(ok=True, expression=r.expression, value=r.value, exact=r.exact)


@router.post("/evaluate", response_model=PadCalcResponse)
@limiter.limit("20/minute")
async def evaluate_selection(
    request: Request,
    response: Response,
    body: PadCalcRequest,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> PadCalcResponse:
    if (body.image_b64 is None) == (body.expression is None):
        raise HTTPException(status_code=400, detail="Send an image or an expression.")
    if body.expression is not None:
        # Edit path: the student typed it, no LLM call, nothing to charge.
        return _evaluate(body.expression)

    try:
        png = base64.b64decode(body.image_b64 or "", validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="That image couldn't be read.")
    if not png.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(status_code=400, detail="That image couldn't be read.")

    # Outside the try below so the gate's 429 reaches the client as is.
    slot = await _kojo_gate(session, user, FEATURE)
    try:
        await session.commit()  # no transaction held across the LLM call (GH #169)
        expr, answered = await read_expression(body.image_b64 or "")
    finally:
        slot.release()
    if expr is None:
        if not answered:
            raise HTTPException(status_code=503, detail="Kojo can't read right now. Try again in a moment.")
        return PadCalcResponse(
            ok=False,
            error="Kojo couldn't read that. Try circling just the numbers.",
            error_kind="unreadable",
        )
    return _evaluate(expr)
