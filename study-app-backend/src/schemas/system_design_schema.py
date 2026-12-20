from __future__ import annotations

import re
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field

# The backend owns no System Design content: the concepts are bundled with the
# frontend. These ids are therefore opaque strings whose SHAPE is validated and
# whose existence is not.
CONCEPT_ID_PATTERN = re.compile(r"^[a-z0-9-]{1,80}$")
EXERCISE_ID_PATTERN = re.compile(r"^[a-z0-9-]{1,80}:(visualizer|project)$")

# Every part a module can have, in display order. Which ones a module actually
# has (and so must finish to complete it) is in services/sd_module_parts.
SUB_MODULES: tuple[str, ...] = ("notes", "video", "visualizer", "project", "design", "quiz")
# The parts of a module not listed in the parts manifest: the original concepts
# and every MCP custom topic.
LEGACY_PARTS: tuple[str, ...] = ("notes", "video", "visualizer", "project", "quiz")
# The only two a client may assert directly. visualizer and project are earned by
# a passing Pyodide run, quiz and design by a graded attempt, so they have their
# own routes.
CLIENT_SUB_MODULES: frozenset[str] = frozenset({"notes", "video"})

# Autosave guards. A workspace is a handful of small Python files; anything past
# these is a client bug or an abuse attempt, not a learner.
MAX_FILES_PER_SUBMISSION = 20
MAX_FILE_NAME_LENGTH = 120
MAX_SUBMISSION_BYTES = 200_000


class _CamelModel(BaseModel):
    """Frontend-facing JSON is camelCase; the Python attributes stay snake_case."""

    model_config = ConfigDict(populate_by_name=True)


class SDProgressDTO(_CamelModel):
    notes_done: bool = Field(default=False, alias="notesDone")
    video_done: bool = Field(default=False, alias="videoDone")
    visualizer_done: bool = Field(default=False, alias="visualizerDone")
    project_done: bool = Field(default=False, alias="projectDone")
    quiz_done: bool = Field(default=False, alias="quizDone")
    quiz_best_score: Optional[int] = Field(default=None, alias="quizBestScore")
    design_done: bool = Field(default=False, alias="designDone")
    design_best_score: Optional[int] = Field(default=None, alias="designBestScore")
    completed_at: Optional[datetime] = Field(default=None, alias="completedAt")


class SDProgressResponse(_CamelModel):
    concepts: dict[str, SDProgressDTO] = Field(default_factory=dict)


# Parts a "Flag this" report may name. "general" is the module as a whole.
FLAG_PARTS: frozenset[str] = frozenset({*SUB_MODULES, "general"})
MAX_FLAG_NOTE_LENGTH = 2000


class SDFlagRequest(_CamelModel):
    part: Optional[str] = Field(default=None, max_length=20)
    note: str = Field(..., min_length=1, max_length=MAX_FLAG_NOTE_LENGTH)


class SDSubModuleRequest(_CamelModel):
    sub_module: str = Field(..., alias="subModule", max_length=40)
    done: bool


class SDSubmissionResponse(_CamelModel):
    files: dict[str, str] = Field(default_factory=dict)
    last_run_passed: bool = Field(default=False, alias="lastRunPassed")
    passed_at: Optional[datetime] = Field(default=None, alias="passedAt")


class SDSubmissionSaveRequest(_CamelModel):
    files: dict[str, str] = Field(default_factory=dict)
    ran_passed: bool = Field(default=False, alias="ranPassed")


# ── quiz grading (implemented in PR 6) ────────────────────────────────────────


class SDMcqResult(_CamelModel):
    id: str = Field(..., max_length=80)
    chosen_index: int = Field(..., alias="chosenIndex", ge=-1, le=3)
    correct_index: int = Field(..., alias="correctIndex", ge=0, le=3)


class SDFrqSubmission(_CamelModel):
    id: str = Field(..., max_length=80)
    prompt: str = Field(..., max_length=4000)
    rubric: str = Field(..., max_length=4000)
    answer: str = Field(default="", max_length=8000)


class SDQuizGradeRequest(_CamelModel):
    notes: str = Field(default="", max_length=60000)
    mcq: list[SDMcqResult] = Field(default_factory=list)
    frq: list[SDFrqSubmission] = Field(default_factory=list)


class SDFrqFeedback(_CamelModel):
    id: str
    is_correct: bool = Field(alias="isCorrect")
    feedback: str = ""
    confidence: float = 0.0
    flagged_uncertain: bool = Field(default=False, alias="flaggedUncertain")


class SDQuizGradeResponse(_CamelModel):
    mcq_score: int = Field(alias="mcqScore")
    frq_score: int = Field(alias="frqScore")
    total_score: int = Field(alias="totalScore")
    passed: bool
    grader_degraded: bool = Field(default=False, alias="graderDegraded")
    frq_feedback: list[SDFrqFeedback] = Field(default_factory=list, alias="frqFeedback")
    concept_completed: bool = Field(default=False, alias="conceptCompleted")


# ── Your design (case studies) ───────────────────────────────────────────────

# One typed section per framework phase. Communication is graded from how the
# whole doc reads, so it has no section of its own.
DESIGN_SECTIONS: tuple[str, ...] = (
    "requirements",
    "estimates",
    "api",
    "data_model",
    "high_level",
    "deep_dive",
    "tradeoffs",
)
MAX_DESIGN_SECTION_LENGTH = 6000
# A whiteboard snapshot, base64 PNG. Generous for a cropped scratch pad export.
MAX_DESIGN_IMAGE_B64 = 6_000_000


class SDDesignGradeRequest(_CamelModel):
    prompt: str = Field(..., min_length=1, max_length=4000)
    # The module's reference design, bundled with the frontend like quiz rubrics.
    reference: str = Field(default="", max_length=12000)
    sections: dict[str, str] = Field(default_factory=dict)
    image_b64: Optional[str] = Field(default=None, alias="imageB64", max_length=MAX_DESIGN_IMAGE_B64)
    level: Optional[str] = Field(default=None, max_length=20)


class SDDesignRow(_CamelModel):
    id: str
    label: str
    verdict: str
    note: str = ""


class SDDesignAttemptDTO(_CamelModel):
    sections: dict[str, str] = Field(default_factory=dict)
    rows: list[SDDesignRow] = Field(default_factory=list)
    total: int
    max_total: int = Field(alias="maxTotal")
    # Points needed to pass: 14 on the full rubric, scaled for a mini design.
    pass_total: int = Field(default=14, alias="passTotal")
    passed: bool
    verdict: str
    summary: str = ""
    created_at: Optional[datetime] = Field(default=None, alias="createdAt")


class SDDesignGradeResponse(SDDesignAttemptDTO):
    concept_completed: bool = Field(default=False, alias="conceptCompleted")


class SDDesignStateResponse(_CamelModel):
    attempt: Optional[SDDesignAttemptDTO] = None
    attempts: int = 0
