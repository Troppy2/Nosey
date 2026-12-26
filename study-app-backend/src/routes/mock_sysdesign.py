"""The System design stage of a mock interview (between Technical and Behavioral).

No `from __future__ import annotations` here: slowapi's limiter wrapper hides
module globals, so a string-annotated body would be read as a query parameter
(rules-gotchas, GH #138).
"""
import json
import logging
import random
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.dependencies import get_beta_user, get_current_user
from src.limiter import limiter
from src.models.mock_interview import MockInterviewSession
from src.models.user import User
from src.routes.kojo import _kojo_gate
from src.routes.mock_interview import (
    HIRE_SCALE,
    STATUS_COMPLETE,
    STATUS_PENDING,
    _candidate_name,
    _clean_writeup,
    _clip_history,
    _company_label,
    _count_loop_as_solved,
    _level_config,
    _load_session,
    _record_transcript,
    _to_response,
    _transcript_text,
)
from src.routes.system_design import _check_png
from src.schemas.mock_sysdesign_schema import (
    SysDesignMessageRequest,
    SysDesignMessageResponse,
    SysDesignPromptResponse,
    SysDesignSubmitRequest,
    SysDesignSubmitResponse,
    UnitMocksResponse,
    UnitMockState,
)
from src.schemas.mock_interview_schema import MockInterviewSessionResponse
from src.schemas.system_design_schema import SDDesignRow
from src.services import sd_mock_service, sd_rubric
from src.services.account_safety_service import screen_user_input
from src.services.llm_service import LLMService
from src.services.mock_interview_turns import model_flag, normalize_covered, plan_turn, resolve_turn, scrub_reply
from src.services.sd_design_service import SDDesignGrader
from src.services.solve_ledger import client_tz_offset
from src.utils.exceptions import LLMException
from src.utils.provider_policy import resolve_request_provider

router = APIRouter(prefix="/mock-interview", tags=["mock-interview"], dependencies=[Depends(get_beta_user)])
# Lives under /system-design because the study track offers these, not the interview loop.
unit_router = APIRouter(prefix="/system-design/unit-mocks", tags=["system-design"], dependencies=[Depends(get_beta_user)])
logger = logging.getLogger(__name__)

FEATURE = "kojo_mock_sd"
STATUS_SYSDESIGN = "sysdesign"
STATUS_SYSDESIGN_COMPLETE = "sysdesign_complete"
# Events on which the whiteboard is read; never on an ordinary turn.
_LOOK_EVENTS = ("take_a_look", "checkpoint", "time_up")
_MAX_NOTE = 400


async def _used_prompt_ids(db: AsyncSession, user_id: int, session_id: int) -> set[str]:
    raws = (
        await db.execute(
            select(MockInterviewSession.sysdesign_prompt).where(
                MockInterviewSession.user_id == user_id,
                MockInterviewSession.id != session_id,
                MockInterviewSession.sysdesign_prompt.is_not(None),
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


def _custom_pool(raw: str | None) -> list[str]:
    try:
        data = json.loads(raw) if raw else None
    except ValueError:
        return []
    if not isinstance(data, dict) or not isinstance(data.get("pool"), list):
        return []
    return [p for p in data["pool"] if isinstance(p, str) and p.strip()]


async def _ensure_prompt(row: MockInterviewSession, db: AsyncSession) -> dict:
    """The round's prompt, picked the first time and kept so a resumed run sees
    the same one. A connected app's pool replaces the bank."""
    if row.sysdesign_prompt:
        try:
            return json.loads(row.sysdesign_prompt)
        except ValueError:
            logger.warning("Unreadable sysdesign prompt on session %s, picking again", row.id)
    pool = _custom_pool(row.sysdesign_questions)
    if pool:
        index = random.randrange(len(pool))
        prompt = sd_mock_service.custom_prompt(index, pool[index])
        row.sysdesign_questions = json.dumps(
            {"pool": pool, "picked": [index], "picked_at": datetime.now(timezone.utc).isoformat()}
        )
    else:
        used = await _used_prompt_ids(db, row.user_id, row.id)
        prompt = sd_mock_service.pick_prompt(row.company, row.level, used, random.Random())
    row.sysdesign_prompt = json.dumps(prompt)
    await db.commit()
    return prompt


def _unit_id(row: MockInterviewSession) -> str | None:
    """The study unit this session closes, or None for an ordinary interview."""
    try:
        prompt = json.loads(row.sysdesign_prompt) if row.sysdesign_prompt else {}
    except ValueError:
        return None
    unit = prompt.get("unit") if isinstance(prompt, dict) else None
    return unit if unit in sd_mock_service.UNIT_MOCKS else None


async def _unit_sessions(db: AsyncSession, user_id: int) -> list[tuple[str, MockInterviewSession]]:
    """This user's unit mocks, newest first."""
    rows = (
        await db.execute(
            select(MockInterviewSession)
            .where(
                MockInterviewSession.user_id == user_id,
                MockInterviewSession.sysdesign_prompt.contains('"unit"'),
            )
            .order_by(MockInterviewSession.id.desc())
        )
    ).scalars().all()
    return [(unit, row) for row in rows if (unit := _unit_id(row))]


@unit_router.get("", response_model=UnitMocksResponse)
async def list_unit_mocks(
    db: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> UnitMocksResponse:
    """Every unit that has a mock, and where the user is with it."""
    units = {unit: UnitMockState() for unit in sd_mock_service.UNIT_MOCKS}
    for unit, row in await _unit_sessions(db, user.id):
        if row.status == STATUS_COMPLETE:
            units[unit].done = True
        else:
            units[unit].in_progress = True
    return UnitMocksResponse(units=units)


@unit_router.post("/{unit_id}", response_model=MockInterviewSessionResponse)
async def start_unit_mock(
    unit_id: str,
    db: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> MockInterviewSessionResponse:
    """Open the unit's mock: the unfinished run when there is one, else a new one."""
    unit = sd_mock_service.UNIT_MOCKS.get(unit_id)
    if unit is None:
        raise HTTPException(status_code=404, detail="This unit has no mock yet.")
    for found, row in await _unit_sessions(db, user.id):
        if found == unit_id and row.status != STATUS_COMPLETE:
            return _to_response(row)
    prompt = sd_mock_service.pick_unit_prompt(unit_id, await _used_prompt_ids(db, user.id, 0))
    row = MockInterviewSession(
        user_id=user.id,
        company="custom",
        custom_company=f"Unit mock: {unit['title']}",
        level="intern",
        stages_config=json.dumps(["sysdesign"]),
        status=STATUS_PENDING,
        sysdesign_prompt=json.dumps(prompt),
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _to_response(row)


@router.post("/{session_id}/sysdesign/prompt", response_model=SysDesignPromptResponse)
async def sysdesign_prompt(
    session_id: int,
    db: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> SysDesignPromptResponse:
    row = await _load_session(session_id, user, db)
    return SysDesignPromptResponse(**await _ensure_prompt(row, db))


@router.post("/{session_id}/sysdesign/message", response_model=SysDesignMessageResponse)
@limiter.limit("8/minute")
async def sysdesign_message(
    request: Request,
    response: Response,
    session_id: int,
    body: SysDesignMessageRequest,
    db: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
) -> SysDesignMessageResponse:
    await screen_user_input(user, "mock_interview", body.message, *body.sections.values())
    _check_png(body.image_b64)
    row = await _load_session(session_id, user, db)
    prompt = await _ensure_prompt(row, db)
    provider = resolve_request_provider(user, body.provider)
    candidate = _candidate_name(user)
    level_cfg = _level_config(row)

    goals = sd_mock_service.GOALS
    covered = normalize_covered(body.covered_goals, goals)
    unit = sd_mock_service.unit_of(prompt)
    followup_cap = sd_mock_service.UNIT_FOLLOWUP_CAP if unit else sd_mock_service.FOLLOWUP_CAP
    turn_cap = sd_mock_service.UNIT_TURN_CAP if unit else sd_mock_service.TURN_CAP
    plan = plan_turn(covered, goals, body.followups_on_current, followup_cap)
    image = body.image_b64 if body.event in _LOOK_EVENTS else None
    history_text = _clip_history("\n".join(
        f"{'You (Interviewer)' if m.role == 'interviewer' else candidate}: {m.content}" for m in body.history
    ))
    full_prompt = sd_mock_service.turn_prompt(
        company_label=_company_label(row),
        level_label=level_cfg["label"],
        rigor=level_cfg["rigor"],
        candidate=candidate,
        prompt=prompt,
        sections=body.sections,
        history_text=history_text,
        message=body.message,
        event=body.event,
        has_image=image is not None,
        current=plan.current,
        nxt=plan.next,
        must_advance=plan.must_advance,
        minutes_left=body.minutes_left,
    )
    # No transaction is held across the model call (GH #169).
    await db.commit()

    # Outside the try below so the gate's 429 reaches the client as is.
    slot = await _kojo_gate(db, user, FEATURE)
    raw: object = ""
    try:
        if image is not None:
            parsed = await sd_mock_service.vision_json(full_prompt, image, "reply")
        else:
            raw = (await LLMService().call_kojo(full_prompt, provider=provider)).strip()
            if raw.startswith("```"):
                raw = raw.split("\n", 1)[1].rsplit("```", 1)[0].strip()
            parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError("not an object")
    except LLMException as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception:
        fallback = scrub_reply(raw) if isinstance(raw, str) and raw and not raw.startswith("{") else ""
        return SysDesignMessageResponse(
            reply=(fallback or "Sorry, could you say a bit more about that?")[:600],
            covered_goals=covered,
            followups_on_current=body.followups_on_current,
        )
    finally:
        slot.release()

    answered_turn = body.message is not None and body.event in (None, "checkpoint")
    result = resolve_turn(
        plan, covered, goals, body.followups_on_current,
        answered_turn=answered_turn, judged_done=model_flag(parsed, "answered"),
    )
    turns = sum(1 for m in body.history if m.role == "user")
    is_done = (
        body.event == "time_up"
        or (answered_turn and plan.current is None)
        or (answered_turn and turns + 1 >= turn_cap)
    )
    reply = scrub_reply(str(parsed.get("reply") or "")) or "Go on."
    _record_transcript(row, "sysdesign", body.history, body.message, reply)
    row.status = STATUS_SYSDESIGN
    await db.commit()
    return SysDesignMessageResponse(
        reply=reply,
        is_done=is_done,
        covered_goals=result.covered,
        followups_on_current=result.followups,
        saw_drawing=image is not None,
    )


@router.post("/{session_id}/sysdesign/submit", response_model=SysDesignSubmitResponse)
@limiter.limit("5/minute")
async def sysdesign_submit(
    request: Request,
    response: Response,
    session_id: int,
    body: SysDesignSubmitRequest,
    db: AsyncSession = Depends(get_session),
    user: User = Depends(get_current_user),
    tz_offset: int = Depends(client_tz_offset),
) -> SysDesignSubmitResponse:
    spoken = [m.content for m in body.history if m.role == "user" and m.content.strip()]
    typed = [v for v in body.sections.values() if v.strip()]
    if not spoken and not typed and body.image_b64 is None:
        raise HTTPException(status_code=400, detail="There is nothing to grade yet. Talk or write through your design first.")
    await screen_user_input(user, "mock_interview", *spoken, *typed, block_harmful=False)
    _check_png(body.image_b64)
    row = await _load_session(session_id, user, db)
    prompt = await _ensure_prompt(row, db)
    level_cfg = _level_config(row)
    candidate = _candidate_name(user)
    full_prompt = sd_mock_service.grading_prompt(
        company_label=_company_label(row),
        level_label=level_cfg["label"],
        rigor=level_cfg["rigor"],
        prompt=prompt,
        sections=body.sections,
        transcript=_transcript_text(body.history, candidate),
        has_image=body.image_b64 is not None,
        time_up=body.time_up,
        hire_scale=" / ".join(HIRE_SCALE),
    )
    await db.commit()

    slot = await _kojo_gate(db, user, FEATURE)
    try:
        data = await SDDesignGrader().grade(full_prompt, body.image_b64)
        if not isinstance(data.get("rows"), dict):
            raise LLMException("Kojo couldn't grade that round. Try again in a moment.")
    except LLMException as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    finally:
        slot.release()

    result = sd_rubric.evaluate(data["rows"])
    notes = data.get("notes") if isinstance(data.get("notes"), dict) else {}
    rows = [
        SDDesignRow(id=r.id, label=r.label, verdict=result.rows[r.id], note=str(notes.get(r.id) or "").strip()[:_MAX_NOTE])
        for r in sd_rubric.ROWS
    ]
    feedback = str(data.get("summary") or "").strip()[:2000] or "Graded."
    row.sysdesign_result = json.dumps({
        "feedback": feedback,
        "verdict": result.verdict,
        "rows": [r.model_dump() for r in rows],
        "total": result.total,
        "max_total": sd_rubric.MAX_TOTAL,
        "passed": result.passed,
        "writeup": _clean_writeup(data.get("writeup")),
        "problem": {"title": prompt["title"]},
        "sections": body.sections,
        "time_up": body.time_up,
    })
    _record_transcript(row, "sysdesign", body.history, None, "")
    if sd_mock_service.unit_of(prompt):
        # The whole session is this one round, so there is no hiring debrief: the
        # feedback is the ending, and it counts as one solved the first time.
        first_finish = row.status != STATUS_COMPLETE
        row.overall_feedback = feedback
        row.status = STATUS_COMPLETE
        if first_finish:
            await _count_loop_as_solved(db, user.id, row.id, tz_offset)
    else:
        row.status = STATUS_SYSDESIGN_COMPLETE
    await db.commit()
    return SysDesignSubmitResponse(
        feedback=feedback,
        verdict=result.verdict,
        rows=rows,
        total=result.total,
        max_total=sd_rubric.MAX_TOTAL,
        passed=result.passed,
    )
