from __future__ import annotations

import base64
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from src.schemas.folder_stats_schema import MissedTopic


# Decoded-byte guards for a scratch-pad drawing (STEM Scratch Pad feature).
# max_length on `work_image` below is a CHARACTER count on the base64 string,
# which is ~33% larger than the decoded PNG; the real, authoritative byte cap
# is enforced separately on the decoded bytes in SubmitAttemptRequest below.
_WORK_IMAGE_MAX_B64_CHARS = 2_500_000  # ~1.9MB decoded, comfortably under Claude's 10MB cap
_WORK_IMAGE_MAX_DECODED_BYTES = 1_500_000
# One drawing per question is legal, so the count cap must cover a full exam
# worked on the pad. The old cap of 6 rejected any submission with more
# drawings (422), blocking the whole submission. OCR fan-out is bounded separately
# by _OCR_CONCURRENCY in grading_service, so this only guards payload size.
_WORK_IMAGE_MAX_COUNT = 60
_WORK_IMAGE_TOTAL_DECODED_BUDGET = 16_000_000
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
WORK_IMAGE_MAX_B64_CHARS = _WORK_IMAGE_MAX_B64_CHARS


def check_work_image(value: str) -> None:
    """Raise ValueError unless ``value`` is a base64 PNG within the size cap."""
    try:
        decoded = base64.b64decode(value, validate=True)
    except Exception as exc:
        raise ValueError("The scratch-pad drawing was not valid base64") from exc
    if len(decoded) > _WORK_IMAGE_MAX_DECODED_BYTES:
        raise ValueError("The scratch-pad drawing is too large")
    if not decoded.startswith(_PNG_MAGIC):
        raise ValueError("Scratch-pad drawings must be PNG images")


class SubmittedAnswer(BaseModel):
    # No longer required to be non-empty on its own: a drawing-only answer
    # (work_image set, answer left blank) is legal. At least one of the two
    # must be present; enforced by the model_validator below rather than a
    # field constraint, since the rule spans two fields.
    question_id: int
    answer: str = Field(default="", max_length=5000)
    # Base64-encoded PNG of the scratch-pad drawing (STEM Scratch Pad
    # feature). Optional, beta-gated at the route. Never persisted: graded via
    # OcrService then discarded (see .claude/design-patterns/ocr-routing.md).
    work_image: Optional[str] = Field(default=None, max_length=_WORK_IMAGE_MAX_B64_CHARS)

    @field_validator("answer")
    @classmethod
    def strip_answer(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def require_answer_or_work(self) -> "SubmittedAnswer":
        if not self.answer and not self.work_image:
            raise ValueError("Provide a typed answer, a drawing, or both")
        return self


class SubmitAttemptRequest(BaseModel):
    answers: list[SubmittedAnswer] = Field(..., min_length=1)
    # Which OCR engine to transcribe scratch-pad drawings with. Resolved and
    # validated server-side via resolve_ocr_engine (STEM Scratch Pad feature);
    # non-beta users cannot override it regardless of what is sent here.
    ocr_engine: Optional[str] = None

    @model_validator(mode="after")
    def validate_work_images(self) -> "SubmitAttemptRequest":
        images = [a.work_image for a in self.answers if a.work_image]
        if len(images) > _WORK_IMAGE_MAX_COUNT:
            raise ValueError(
                f"At most {_WORK_IMAGE_MAX_COUNT} scratch-pad drawings can be submitted at once"
            )
        total_decoded = 0
        for image_b64 in images:
            try:
                decoded = base64.b64decode(image_b64, validate=True)
            except Exception as exc:
                raise ValueError("A scratch-pad drawing was not valid base64") from exc
            if len(decoded) > _WORK_IMAGE_MAX_DECODED_BYTES:
                raise ValueError("A scratch-pad drawing is too large")
            if not decoded.startswith(_PNG_MAGIC):
                raise ValueError("Scratch-pad drawings must be PNG images")
            total_decoded += len(decoded)
        if total_decoded > _WORK_IMAGE_TOTAL_DECODED_BUDGET:
            raise ValueError("Scratch-pad drawings are too large in total")
        return self


class FeedbackStep(BaseModel):
    description: str
    expression: str = ""


class FeedbackSections(BaseModel):
    """A grade's feedback split into the parts Results lays out (migration 090).

    note: one sentence; on a right answer the key idea, on a right answer with
    a flaw (a bad line, an unlabeled or unfinished final value) the warning.
    what_to_fix: wrong answers only. key_steps: the short path (wrong only).
    steps: the full solution, behind a toggle. final_answer: shown once.
    graph: an already-rendered chart/graph Markdown block, or "".
    """
    version: int = 1
    note: str = ""
    what_to_fix: str = ""
    key_steps: list[FeedbackStep] = Field(default_factory=list)
    steps: list[FeedbackStep] = Field(default_factory=list)
    final_answer: str = ""
    graph: str = ""


class AnswerResult(BaseModel):
    question_id: int
    question_text: Optional[str] = None
    user_answer: str
    correct_answer: Optional[str] = None
    is_correct: bool
    feedback: Optional[str] = None
    reasoning: Optional[str] = None
    confidence: Optional[float] = None
    flagged_uncertain: bool = False
    is_math: bool = False
    # What the OCR engine read from a scratch-pad drawing, if one was
    # submitted (STEM Scratch Pad feature). Persisted on UserAnswer since
    # GH #149 so Results can show it on a later visit too. Shown to the
    # student so an OCR misread is diagnosable rather than reading as an
    # inexplicable grade.
    work_transcript: Optional[str] = None
    # The correct answer was worked out by Nosey, not taken from the uploaded
    # practice test's answer key (GH #133).
    answer_inferred: bool = False
    # The correct answer came from the student's uploaded answer sheet.
    answer_from_sheet: bool = False
    # The question's topic tag (migration 071); None when untagged.
    topic: Optional[str] = None
    # OCR redo state (GH #149): None (no drawing), ok, needs_input, resolved,
    # skipped. While needs_input, correct_answer / feedback / reasoning are
    # redacted so the answer key cannot be copied into the redo.
    ocr_status: Optional[str] = None
    # The kept strokes, only while needs_input, so the pad reopens with them.
    work_strokes: Optional[str] = None
    # Multi-part problems (GH #151): Results groups parts under their setup.
    group_id: Optional[int] = None
    group_label: Optional[str] = None
    group_stem: Optional[str] = None
    part_label: Optional[str] = None
    # "agent" when a connected MCP agent regraded this answer, else None.
    graded_by: Optional[str] = None
    # Structured feedback for the Results layout; None means render `feedback`.
    feedback_sections: Optional[FeedbackSections] = None
    # Objective questions: the type and option texts, so a remake can re-pick.
    question_type: Optional[str] = None
    options: Optional[list[str]] = None
    # Quiz remakes (migration 091). While remake_available is true the answer
    # key is redacted (correct_answer, reasoning, steps, final answer) so the
    # remake cannot copy it; "Show answer" (answer_revealed) gives it up.
    remake_available: bool = False
    remake_status: Optional[str] = None
    remake_answer: Optional[str] = None
    remake_wrong: Optional[str] = None
    remake_right: Optional[str] = None
    remake_work_transcript: Optional[str] = None
    remake_feedback: Optional[FeedbackSections] = None
    remake_appeal_status: Optional[str] = None
    answer_revealed: bool = False


class AttemptResult(BaseModel):
    attempt_id: int
    attempt_number: int
    score: float
    correct_count: int
    total: int
    answers: list[AnswerResult]
    # True while any answer is needs_input: the score can still change.
    is_provisional: bool = False
    # Score with remakes (half credit each); None until the first remake.
    remake_score: Optional[float] = None


class AttemptSummary(BaseModel):
    id: int
    attempt_number: int
    score: float
    correct_count: int
    total: int
    created_at: datetime
    is_provisional: bool = False
    remake_score: Optional[float] = None


class AttemptDetail(AttemptSummary):
    test_id: int
    folder_id: Optional[int] = None
    test_title: str = ""
    answers: list[AnswerResult]
    # Topics with at least one wrong answer in this attempt, most missed
    # first. Empty when the test's questions are untagged.
    missed_topics: list["MissedTopic"] = Field(default_factory=list)


class FRQGrade(BaseModel):
    is_correct: bool
    feedback: Optional[str] = None
    reasoning: Optional[str] = None
    flagged_uncertain: bool = False
    confidence: float = 0.0
    # Echoed back so the route can put it on AnswerResult.work_transcript
    # without re-fetching. Not a DB column; grade_math_answer sets this only
    # when it was passed a work: OcrResult (STEM Scratch Pad feature).
    work_transcript: Optional[str] = None
    # The same feedback as sections (migration 090). `feedback` stays the
    # Markdown version for the MCP, Kojo and older clients.
    sections: Optional[FeedbackSections] = None


# Confidence floor below which a transcript is context-only in grading and
# must not affect the correctness verdict. Lives here, not in ocr_service.py
# or llm_service.py, so both can import it without a circular dependency
# (ocr_service imports LLMService; llm_service must not import ocr_service).
OCR_LOW_CONFIDENCE_THRESHOLD = 0.4


class OcrResult(BaseModel):
    """What one OCR engine read from a scratch-pad drawing.

    See .claude/design-patterns/ocr-routing.md. Every engine returns this same
    shape so the engine choice affects only transcription fidelity, never
    grading policy: grading always runs its own prompt through its own
    provider chain regardless of which engine produced the transcript.
    """

    transcript: str
    # Free-text spatial description (layout, crossed-out work, boxed answers)
    # a plain LaTeX transcript would lose. Claude fills this in the same
    # vision call; an engine with no layout awareness returns None and the
    # grading prompt simply omits that section.
    layout_notes: Optional[str] = None
    # Required, not optional. Below a floor (checked in grade_math_answer),
    # the transcript is used as context only and must never flip is_correct
    # to false: an OCR misread must never read as "the student was wrong."
    confidence: float
    engine: str
    # The student's working without restated problem text, headings or side
    # remarks; shown as their answer when they drew it (GH #157). Grading
    # still reads the full transcript. None when nothing was dropped.
    answer_work: Optional[str] = None


class DraftAttemptAnswer(BaseModel):
    """A draft answer saved while test is in progress."""
    question_id: int
    user_answer: str = Field(..., min_length=0, max_length=5000)  # Allow empty for drafts
    # Scratch-pad strokes captured so far, as opaque JSON (the frontend's
    # stroke format), so a drawing resumes across devices the same way a
    # typed answer does. Cleared implicitly when the draft is deleted at
    # submit time (GradingService.submit_and_grade); never present on a
    # graded UserAnswer. Omitted (None) keeps the saved drawing, "" clears it.
    work_strokes: Optional[str] = Field(default=None, max_length=200_000)


class SaveDraftAttemptRequest(BaseModel):
    """Save current progress on a test."""
    answers: list[DraftAttemptAnswer] = Field(..., min_length=0)


class ResumableTestInfo(BaseModel):
    """Info about a test that can be resumed."""
    test_id: int
    test_title: str
    attempt_id: int
    attempt_number: int
    exited_at: datetime
    answered_question_count: int
    total_question_count: int


class DraftAttemptResponse(BaseModel):
    """Response when loading a draft attempt for resuming."""
    attempt_id: int
    attempt_number: int
    answers: list[DraftAttemptAnswer]
    exited_at: Optional[datetime] = None


class ReviewSummaryResponse(BaseModel):
    summary: str


# OCR redo states on UserAnswer.ocr_status (GH #149). None means no drawing.
OCR_STATUS_OK = "ok"
OCR_STATUS_NEEDS_INPUT = "needs_input"
# UserAnswer.graded_by value for grades written by an MCP agent (migration 073).
GRADED_BY_AGENT = "agent"
OCR_STATUS_RESOLVED = "resolved"
OCR_STATUS_SKIPPED = "skipped"


class RedoAnswerRequest(BaseModel):
    """The student's one redo of a needs_input answer (GH #149).

    Same shape and limits as a SubmittedAnswer: a typed answer, a fixed
    drawing, or both.
    """

    answer: str = Field(default="", max_length=5000)
    work_image: Optional[str] = Field(default=None, max_length=_WORK_IMAGE_MAX_B64_CHARS)
    ocr_engine: Optional[str] = None

    @field_validator("answer")
    @classmethod
    def strip_answer(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def validate_redo(self) -> "RedoAnswerRequest":
        if not self.answer and not self.work_image:
            raise ValueError("Provide a typed answer, a drawing, or both")
        if self.work_image:
            try:
                decoded = base64.b64decode(self.work_image, validate=True)
            except Exception as exc:
                raise ValueError("The scratch-pad drawing was not valid base64") from exc
            if len(decoded) > _WORK_IMAGE_MAX_DECODED_BYTES:
                raise ValueError("The scratch-pad drawing is too large")
            if not decoded.startswith(_PNG_MAGIC):
                raise ValueError("Scratch-pad drawings must be PNG images")
        return self


class SkipUnreadableRequest(BaseModel):
    """Grade needs_input answers as blank. Empty question_ids means all of them."""

    question_ids: list[int] = Field(default_factory=list, max_length=200)


class RedoAnswerResponse(BaseModel):
    """The regraded answers plus the attempt's updated score."""

    attempt_id: int
    score: float
    correct_count: int
    total: int
    is_provisional: bool
    answers: list[AnswerResult]


class RemakeRequest(BaseModel):
    """One remake of a wrong answer for half credit (spec-quiz-remakes.md)."""

    answer: str = Field(default="", max_length=5000)
    work_image: Optional[str] = Field(default=None, max_length=_WORK_IMAGE_MAX_B64_CHARS)
    ocr_engine: Optional[str] = None
    what_wrong: str = Field(max_length=2000)
    what_right: str = Field(max_length=2000)

    @field_validator("answer", "what_wrong", "what_right")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def validate_remake(self) -> "RemakeRequest":
        if not self.answer and not self.work_image:
            raise ValueError("Give a new answer, a drawing, or both")
        if not self.what_wrong or not self.what_right:
            raise ValueError("Write what you got wrong and what you got right")
        if self.work_image:
            try:
                decoded = base64.b64decode(self.work_image, validate=True)
            except Exception as exc:
                raise ValueError("The scratch-pad drawing was not valid base64") from exc
            if len(decoded) > _WORK_IMAGE_MAX_DECODED_BYTES:
                raise ValueError("The scratch-pad drawing is too large")
            if not decoded.startswith(_PNG_MAGIC):
                raise ValueError("Scratch-pad drawings must be PNG images")
        return self


class RemakeAppealRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=2000)

    @field_validator("reason")
    @classmethod
    def strip_reason(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Say why Kojo should look again")
        return value


class RemakeResponse(BaseModel):
    """The remade (or revealed) answer plus both scores."""

    attempt_id: int
    score: float
    remake_score: Optional[float] = None
    answer: AnswerResult
