"""System Design "Your design": grade a case study design against the shared
rubric, keep every attempt, and feed the best one into module progress.

The second LLM touchpoint of System Design mode (the first is FRQ grading).
One grading call per submission:
- with a whiteboard snapshot, one vision call per engine in OCR_ENGINE_ORDER
  (Gemini, then Claude), moving on when an engine fails and never re-raising
  inside that loop (provider-loop rule);
- without one, LLMService.complete_json, which runs its own provider fallback.
The image is never logged.
"""
from __future__ import annotations

import json
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.models.system_design import SDDesignAttempt
from src.repositories.system_design_repository import SystemDesignRepository
from src.schemas.system_design_schema import (
    DESIGN_SECTIONS,
    MAX_DESIGN_SECTION_LENGTH,
    SDDesignAttemptDTO,
    SDDesignGradeRequest,
    SDDesignGradeResponse,
    SDDesignRow,
    SDDesignStateResponse,
)
from src.services import sd_rubric
from src.services.llm_service import LLMService
from src.services.sd_module_parts import design_focus
from src.services.system_design_service import SystemDesignService, validate_concept_id
from src.utils.exceptions import LLMException, ValidationException
from src.utils.logger import get_logger

logger = get_logger(__name__)

_SECTION_LABELS = {
    "requirements": "Requirements",
    "estimates": "Estimates",
    "api": "API",
    "data_model": "Data model",
    "high_level": "High-level design",
    "deep_dive": "Deep dive and scaling",
    "tradeoffs": "Trade-offs",
}
_LEVEL_GUIDE = {
    "intern": "an intern: expect a working design and some reasoning about scale.",
    "junior": "a junior engineer: expect a working design, reasoning about scale and a few trade-offs.",
    "mid": "a mid-level engineer: expect sound scaling decisions with trade-offs.",
    "senior": "a senior engineer: expect them to lead the deep dives and weigh alternatives.",
    "staff": "a staff engineer: expect depth, breadth and clear judgment across the design.",
}
_MAX_NOTE = 400
_MAX_SUMMARY = 800


def clean_sections(raw: dict[str, str]) -> dict[str, str]:
    """Known sections only, trimmed and capped. Raises when nothing is written."""
    sections: dict[str, str] = {}
    for key in DESIGN_SECTIONS:
        text = str(raw.get(key) or "").strip()
        if len(text) > MAX_DESIGN_SECTION_LENGTH:
            raise ValidationException("One section is too long")
        sections[key] = text
    if not any(sections.values()):
        raise ValidationException("Write your design before asking Kojo to grade it.")
    return sections


def build_prompt(
    body: SDDesignGradeRequest,
    sections: dict[str, str],
    has_image: bool,
    focus: tuple[str, ...] | None = None,
) -> str:
    """`focus` is a module's mini design: only those rows and their sections are
    shown and graded."""
    graded = sd_rubric.focus_ids(focus)
    shown = [key for key in DESIGN_SECTIONS if key in graded]
    doc = "\n\n".join(
        f"## {_SECTION_LABELS[key]}\n{sections[key] or '(left empty)'}" for key in shown
    )
    scope_line = (
        ""
        if len(graded) == len(sd_rubric.ROWS)
        else "This is a short practice design for one module. Grade ONLY the rubric rows listed below; "
        "the student was not asked for the other parts, so ignore their absence.\n"
    )
    level = _LEVEL_GUIDE.get((body.level or "").lower(), _LEVEL_GUIDE["junior"])
    image_line = (
        "The image is the student's whiteboard drawing of the design. Read it together with the document.\n"
        if has_image
        else ""
    )
    return f"""You are Kojo, grading a student's system design for a practice interview.
{image_line}
PROMPT THE STUDENT ANSWERED:
{body.prompt}

REFERENCE DESIGN (private to you; one good answer among many, not the only right one):
{body.reference or "(none supplied: grade on general system design practice)"}

STUDENT'S DESIGN DOCUMENT:
{doc}

{scope_line}Grade it as you would for {level}
Score every rubric row with exactly one verdict: strong, pass, borderline or needs_work.
- An empty or missing part is needs_work for its row.
- Reward a different design than the reference when it meets the requirements and is justified.
- communication, when listed, is how clearly the whole document reasons, not a separate section.

RUBRIC ROWS:
{sd_rubric.rubric_prompt_block(graded)}

For each row write one short sentence the student reads: what was good, or what is missing and what to add.
Sentence case, no all caps, no em dashes.

Return JSON only:
{{"rows": {{"{graded[0]}": "pass", ...one entry per row id listed above}}, "notes": {{"{graded[0]}": "one sentence", ...}}, "summary": "two or three sentences on the design overall and the single most useful next step"}}"""


async def vision_json(prompt: str, image_b64: str, required: str) -> dict:
    """JSON from whichever vision engine answers, trying them in OCR order."""
    llm = LLMService()
    available = {
        "gemini": (settings.google_ai_api_key, llm._complete_vision_gemini),
        "claude": (settings.anthropic_api_key, llm._complete_vision_anthropic),
    }
    order = [name.strip().lower() for name in settings.ocr_engine_order.split(",")]
    order += [name for name in available if name not in order]
    engines = [available[name][1] for name in order if name in available and available[name][0]]
    if not engines:
        engines.append(llm._complete_vision_anthropic)
    for call in engines:
        try:
            raw = await call(image_b64, "image/png", prompt)
            data = llm._loads_json(raw)
            if isinstance(data, dict) and data.get(required):
                return data
        except Exception as exc:  # next engine; never re-raised inside the loop
            logger.warning("Design image call failed on one engine: %s", exc)
    raise LLMException("Kojo can't read drawings right now. Try again in a moment.")


class SDDesignGrader:
    """The model call. Stateless; patched in tests."""

    async def grade(self, prompt: str, image_b64: Optional[str]) -> dict:
        if not image_b64:
            return await LLMService().complete_json(prompt)
        return await vision_json(prompt, image_b64, "rows")


def _rows_dto(result: sd_rubric.RubricResult, notes: dict) -> list[SDDesignRow]:
    """One entry per graded row (all eight, or a module's focus rows)."""
    return [
        SDDesignRow(
            id=row.id,
            label=row.label,
            verdict=result.rows[row.id],
            note=str(notes.get(row.id) or "").strip()[:_MAX_NOTE],
        )
        for row in sd_rubric.ROWS
        if row.id in result.rows
    ]


def _attempt_dto(row: SDDesignAttempt) -> SDDesignAttemptDTO:
    rows = [SDDesignRow(**item) for item in json.loads(row.rows_json or "[]")]
    return SDDesignAttemptDTO(
        sections=json.loads(row.sections_json or "{}"),
        rows=rows,
        total=row.total,
        # An attempt stores only the rows it graded, so a mini design reads 3 x n.
        max_total=sd_rubric.POINTS["strong"] * max(1, len(rows)),
        pass_total=sd_rubric.pass_total(len(rows)),
        passed=row.passed,
        verdict=row.verdict,
        summary=row.summary,
        created_at=row.created_at,
    )


class SDDesignService:
    """Stateless, per request."""

    async def state(self, user_id: int, concept_id: str, session: AsyncSession) -> SDDesignStateResponse:
        validate_concept_id(concept_id)
        latest = (
            await session.execute(
                select(SDDesignAttempt)
                .where(SDDesignAttempt.user_id == user_id, SDDesignAttempt.concept_id == concept_id)
                .order_by(SDDesignAttempt.id.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        count = (
            await session.execute(
                select(func.count())
                .select_from(SDDesignAttempt)
                .where(SDDesignAttempt.user_id == user_id, SDDesignAttempt.concept_id == concept_id)
            )
        ).scalar_one()
        return SDDesignStateResponse(attempt=_attempt_dto(latest) if latest else None, attempts=int(count))

    async def grade(
        self,
        user_id: int,
        concept_id: str,
        body: SDDesignGradeRequest,
        sections: dict[str, str],
        session: AsyncSession,
        tz_offset_minutes: int = 0,
    ) -> SDDesignGradeResponse:
        validate_concept_id(concept_id)
        # Which rows count comes from the server's manifest, never the client.
        focus = design_focus(concept_id)
        prompt = build_prompt(body, sections, has_image=bool(body.image_b64), focus=focus)
        # No transaction is held across the model call (GH #169).
        await session.commit()
        data = await SDDesignGrader().grade(prompt, body.image_b64)

        result = sd_rubric.evaluate(dict(data.get("rows") or {}), focus)
        rows = _rows_dto(result, dict(data.get("notes") or {}))
        summary = str(data.get("summary") or "").strip()[:_MAX_SUMMARY]

        attempt = SDDesignAttempt(
            user_id=user_id,
            concept_id=concept_id,
            sections_json=json.dumps(sections),
            rows_json=json.dumps([row.model_dump() for row in rows]),
            summary=summary,
            total=result.total,
            passed=result.passed,
            verdict=result.verdict,
        )
        session.add(attempt)

        repo = SystemDesignRepository(session)
        existing = await repo.get_concept_progress(user_id, concept_id)
        best = max(result.total, (existing.design_best_score if existing else None) or 0)
        progress = await repo.upsert_progress(
            user_id,
            concept_id,
            design_done=bool((existing and existing.design_done) or result.passed),
            design_best_score=best,
        )
        was_complete = progress.completed_at is not None
        await SystemDesignService.count_if_completed(session, user_id, progress, tz_offset_minutes)
        await session.commit()
        await session.refresh(attempt)

        dto = _attempt_dto(attempt)
        return SDDesignGradeResponse(
            **dto.model_dump(),
            concept_completed=(not was_complete and progress.completed_at is not None),
        )
