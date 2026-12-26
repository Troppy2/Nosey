"""The System design stage of a mock interview."""
from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field, field_validator

from src.schemas.mock_interview_schema import MAX_ANSWER_CHARS, InterviewChatMessage
from src.schemas.system_design_schema import (
    DESIGN_SECTIONS,
    MAX_DESIGN_IMAGE_B64,
    MAX_DESIGN_SECTION_LENGTH,
    SDDesignRow,
)


class SysDesignPromptResponse(BaseModel):
    """What the candidate sees. The reference design never leaves the server."""

    id: str
    title: str
    prompt: str
    scope: str = ""
    # Set on a unit mock: the study unit it closes.
    unit: Optional[str] = None


class UnitMockState(BaseModel):
    done: bool = False
    # An unfinished run, so the page can say Resume.
    in_progress: bool = False


class UnitMocksResponse(BaseModel):
    units: dict[str, UnitMockState]


class _SysDesignBoard(BaseModel):
    history: list[InterviewChatMessage] = Field(default_factory=list, max_length=200)
    provider: Optional[str] = Field(default=None)
    # The typed design doc, one entry per framework phase.
    sections: dict[str, str] = Field(default_factory=dict)
    # PNG of the whiteboard. Only sent at checkpoints, on "take a look" and at grading.
    image_b64: Optional[str] = Field(default=None, max_length=MAX_DESIGN_IMAGE_B64)

    # Both are stored and sent to a model, so bound them here.
    @field_validator("sections")
    @classmethod
    def _known_sections_only(cls, value: dict[str, str]) -> dict[str, str]:
        return {key: value[key][:MAX_DESIGN_SECTION_LENGTH] for key in DESIGN_SECTIONS if key in value}

    @field_validator("history")
    @classmethod
    def _bounded_lines(cls, value: list[InterviewChatMessage]) -> list[InterviewChatMessage]:
        return [m.model_copy(update={"content": m.content[:MAX_ANSWER_CHARS]}) for m in value]


class SysDesignMessageRequest(_SysDesignBoard):
    message: Optional[str] = Field(default=None, max_length=MAX_ANSWER_CHARS)
    covered_goals: list[str] = Field(default_factory=list)
    followups_on_current: int = Field(default=0, ge=0, le=5)
    event: Optional[str] = Field(default=None, pattern="^(take_a_look|checkpoint|time_up|nudge)$")
    minutes_left: Optional[int] = Field(default=None, ge=0, le=60)


class SysDesignMessageResponse(BaseModel):
    reply: str
    is_done: bool = False
    covered_goals: list[str] = Field(default_factory=list)
    followups_on_current: int = 0
    saw_drawing: bool = False


class SysDesignSubmitRequest(_SysDesignBoard):
    time_up: bool = False


class SysDesignSubmitResponse(BaseModel):
    feedback: str
    verdict: str
    rows: list[SDDesignRow]
    total: int
    max_total: int
    passed: bool
