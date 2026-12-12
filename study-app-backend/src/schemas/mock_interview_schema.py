from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator


VALID_LEVELS = {"intern", "junior", "mid", "senior"}


def _normalize_level(value: str | None) -> str:
    """Restrict to the four known levels, defaulting anything else to intern."""
    if not value:
        return "intern"
    normalized = value.strip().lower()
    return normalized if normalized in VALID_LEVELS else "intern"


class CustomProblemRef(BaseModel):
    """A single coding problem chosen for a custom-company interview: either drawn
    from the topic taxonomy or pasted by the user (slug from a URL / slugified title)."""
    slug: str = Field(..., min_length=1, max_length=200)
    title: str = Field(default="", max_length=200)
    difficulty: str = Field(default="Medium", max_length=16)


class MockCustomConfig(BaseModel):
    """JD-derived configuration for a custom-company interview. Persisted as JSON on
    the session and used to source Stage 1/2 problems and flavor the LLM prompts."""
    role_focus: str = Field(default="", max_length=600)
    culture: str = Field(default="", max_length=600)
    topics: list[str] = Field(default_factory=list)
    subtopics: list[str] = Field(default_factory=list)
    difficulties: list[str] = Field(default_factory=list)
    problems: list[CustomProblemRef] = Field(default_factory=list)


class MockInterviewCreateRequest(BaseModel):
    company: str = Field(..., min_length=1, max_length=64)
    stages: list[str] = Field(default=["stage1", "stage2", "stage3"])
    level: str = Field(default="intern", max_length=16)
    # Present only when company == "custom".
    custom_company: Optional[str] = Field(default=None, max_length=120)
    jd_text: Optional[str] = Field(default=None, max_length=20000)
    custom_config: Optional[MockCustomConfig] = Field(default=None)

    @field_validator("level")
    @classmethod
    def _validate_level(cls, value: str) -> str:
        return _normalize_level(value)


class MockInterviewSessionResponse(BaseModel):
    id: int
    company: str
    level: str = "intern"
    custom_company: Optional[str] = None
    jd_text: Optional[str] = None
    custom_config: Optional[MockCustomConfig] = None
    stages_config: str
    status: str
    resume_screen: Optional[str] = None
    stage1_results: Optional[str] = None
    stage2_script: Optional[str] = None
    stage2_submission: Optional[str] = None
    stage3_script: Optional[str] = None
    stage3_answers: Optional[str] = None
    sysdesign_prompt: Optional[str] = None
    sysdesign_result: Optional[str] = None
    aicoding_task: Optional[str] = None
    aicoding_result: Optional[str] = None
    aicoding_rows: Optional[list[dict]] = None
    overall_feedback: Optional[str] = None
    # Cloud-synced run snapshot. The client hydrates from this when it is newer than
    # its own localStorage copy, which is what makes a run resumable anywhere.
    progress_json: Optional[str] = None
    progress_updated_at: Optional[str] = None
    resume_file_name: Optional[str] = None
    resume_grill: Optional[str] = None
    skill_ratings: Optional[str] = None
    created_at: Optional[str] = None


class MockProgressSyncRequest(BaseModel):
    """One push of the client's whole run snapshot. Sent debounced, last write wins.
    The cap is generous (a snapshot carries three OA solutions plus two chat
    transcripts) but bounded so a runaway client cannot fill the column."""
    progress_json: str = Field(..., max_length=400_000)


# Resume Screen (optional first stage): simulated ATS evaluation.
class ResumeScreenResult(BaseModel):
    ats_score: int = Field(default=0, ge=0, le=100)
    passes_oa: bool = False
    verdict: str = ""               # short label, e.g. "Likely to pass the screen"
    matched_keywords: list[str] = Field(default_factory=list)
    missing_keywords: list[str] = Field(default_factory=list)
    strengths: list[str] = Field(default_factory=list)
    gaps: list[str] = Field(default_factory=list)
    fixes: list[str] = Field(default_factory=list)
    summary: str = ""


# The one resume a user keeps for mock interviews. The text itself stays server side;
# the client only needs enough to show what is saved.
class SavedResumeResponse(BaseModel):
    file_name: Optional[str] = None  # None for a pasted resume
    updated_at: Optional[str] = None
    chars: int = 0


# Stage 1 grading
class Stage1Submission(BaseModel):
    slug: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    difficulty: str = Field(..., min_length=1)
    code: str = Field(default="", max_length=20000)
    time_used_ms: int = Field(default=0)
    test_results: str = Field(default="[]", max_length=20000)
    all_passed: bool = Field(default=False)
    # Real execution counts from the in-app Pyodide runner. tests_total == 0
    # means the problem could not be executed (verdict falls back to heuristics).
    tests_passed: int = Field(default=0, ge=0)
    tests_total: int = Field(default=0, ge=0)
    # Hidden test results, run in the browser on submit. hidden_total == 0 means hidden
    # tests were unavailable for this problem and grading falls back to the samples.
    hidden_passed: int = Field(default=0, ge=0)
    hidden_total: int = Field(default=0, ge=0)
    hidden_failures: list[dict] = Field(default_factory=list, max_length=20)


class Stage1HiddenTestsExample(BaseModel):
    input_text: str = Field(..., max_length=4000)
    output_text: str = Field(default="", max_length=4000)


class Stage1HiddenTestsRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    statement: str = Field(..., min_length=1, max_length=16000)
    examples: list[Stage1HiddenTestsExample] = Field(..., min_length=1, max_length=10)
    # LeetCode's Python starter. The runner builds TreeNode/ListNode inputs from the
    # method's type hints, so the reference must keep this exact signature.
    starter_code: str = Field(default="", max_length=8000)


class Stage1HiddenTestsResponse(BaseModel):
    reference_code: str
    inputs: list[str]


class Stage1GradeRequest(BaseModel):
    submissions: list[Stage1Submission]
    provider: Optional[str] = Field(default=None)


class Stage1QuestionResult(BaseModel):
    slug: str
    title: str
    difficulty: str
    code: str
    time_used_ms: int
    verdict: str          # "strong" | "pass" | "borderline" | "needs_work"
    feedback: str
    hidden_passed: int = 0
    hidden_total: int = 0
    hidden_failures: list[dict] = Field(default_factory=list)


class Stage1GradeResponse(BaseModel):
    results: list[Stage1QuestionResult]


# Stage 2 submission
class Stage2SubmitRequest(BaseModel):
    code: str = Field(default="", max_length=20000)
    problem_title: str = Field(default="the coding problem", max_length=200)
    problem_slug: str = Field(default="", max_length=200)
    provider: Optional[str] = Field(default=None)
    # The whole technical round, so grading sees the approach talk, the hints and
    # the closing questions, not just the final code.
    problem: Optional[CodingProblemInfo] = None
    history: list[InterviewChatMessage] = Field(default_factory=list, max_length=200)
    hints_used: int = Field(default=0, ge=0, le=50)
    time_up: bool = False
    samples_passed: int = Field(default=0, ge=0, le=50)
    samples_total: int = Field(default=0, ge=0, le=50)


class Stage2SubmitResponse(BaseModel):
    feedback: str
    verdict: Optional[str] = None


# ── Conversational interview (Stage 2 + Stage 3) ──────────────────────────────

# One spoken answer in a voice round. Dictated answers run long (a 3,500 character
# answer is under 4 minutes of talking), so this only stops pasted walls of text.
MAX_ANSWER_CHARS = 12000


class InterviewChatMessage(BaseModel):
    role: str    # "user" | "interviewer"
    content: str


class CodingProblemExample(BaseModel):
    input_text: str = Field(default="", max_length=4000)
    output_text: str = Field(default="", max_length=4000)
    explanation_text: Optional[str] = Field(default=None, max_length=4000)


class CodingProblemInfo(BaseModel):
    title: str = Field(..., max_length=300)
    slug: str = Field(..., max_length=200)
    difficulty: str = Field(..., max_length=20)
    # Plain text or markdown; always filled so Kojo can answer clarifying questions.
    prompt: str = Field(default="", max_length=20000)
    # LeetCode's statement HTML for catalog problems (rendered instead of prompt).
    prompt_html: str = Field(default="", max_length=60000)
    examples: list[CodingProblemExample] = Field(default_factory=list, max_length=10)
    starter_code: str = Field(default="", max_length=20000)
    source: str = Field(default="novel", max_length=20)  # "novel" | "catalog" | "custom"
    # Constraints, the follow-up and any stated target complexity, held back from the
    # candidate's screen. Kojo reveals them only when asked (GH #221).
    interviewer_notes: str = Field(default="", max_length=8000)


class Stage2ProblemRequest(BaseModel):
    provider: Optional[str] = Field(default=None)


class Stage2MessageRequest(BaseModel):
    message: Optional[str] = Field(default=None, max_length=MAX_ANSWER_CHARS)
    history: list[InterviewChatMessage] = Field(default=[])
    provider: Optional[str] = Field(default=None)
    # Running set of interview goals already covered, echoed back by the client
    # each turn so the server can track coverage without server-side state.
    covered_goals: list[str] = Field(default_factory=list)
    # The problem prepared by /stage2/problem, held by the client until Kojo presents it.
    problem: Optional[CodingProblemInfo] = None
    # The live editor, sent every turn so Kojo reads it like a shared doc.
    code: str = Field(default="", max_length=20000)
    hints_used: int = Field(default=0, ge=0, le=50)
    minutes_left: Optional[int] = Field(default=None, ge=0, le=120)
    # A turn the candidate did not type: "hint" (hint button), "nudge" (long stall)
    # or "time_up" (the 45 minute clock hit zero).
    event: Optional[str] = Field(default=None, pattern="^(hint|nudge|time_up)$")
    # Answers on the current step that did not finish it, echoed from the last response.
    followups_on_current: int = Field(default=0, ge=0, le=50)


class Stage2MessageResponse(BaseModel):
    reply: str
    coding_problem: Optional[CodingProblemInfo] = None
    is_done: bool = False
    covered_goals: list[str] = Field(default_factory=list)
    hint_given: bool = False
    followups_on_current: int = 0


# Resume deep dive (the grill that follows the ATS scan). Same contract as the
# Stage 2/3 chats: the client carries the transcript and the covered goals.
class ResumeGrillMessageRequest(BaseModel):
    message: Optional[str] = Field(default=None, max_length=MAX_ANSWER_CHARS)
    history: list[InterviewChatMessage] = Field(default=[])
    provider: Optional[str] = Field(default=None)
    covered_goals: list[str] = Field(default_factory=list)
    # Follow-ups already asked on the current question, echoed from the last response.
    followups_on_current: int = Field(default=0, ge=0, le=5)


class ResumeGrillMessageResponse(BaseModel):
    reply: str
    is_done: bool = False
    covered_goals: list[str] = Field(default_factory=list)
    followups_on_current: int = 0


class Stage3MessageRequest(BaseModel):
    message: Optional[str] = Field(default=None, max_length=MAX_ANSWER_CHARS)
    history: list[InterviewChatMessage] = Field(default=[])
    provider: Optional[str] = Field(default=None)
    covered_goals: list[str] = Field(default_factory=list)
    # Follow-up probes Kojo has already asked on the current story (max 2).
    followups_on_current: int = Field(default=0, ge=0, le=5)


class Stage3MessageResponse(BaseModel):
    reply: str
    is_done: bool = False
    covered_goals: list[str] = Field(default_factory=list)
    is_followup: bool = False


# Final summary
class FinishRequest(BaseModel):
    provider: Optional[str] = Field(default=None)
    # Browser's getTimezoneOffset(): puts the finished loop on the user's local day.
    tz_offset_minutes: int = Field(default=0, ge=-840, le=840)


class FinishResponse(BaseModel):
    overall_feedback: str
    resume_verdict: Optional[str] = None
    stage1_verdict: Optional[str] = None
    stage2_verdict: Optional[str] = None
    stage3_verdict: Optional[str] = None
    sysdesign_verdict: Optional[str] = None
    aicoding_verdict: Optional[str] = None
    # Per rubric row: {id, label, verdict, note}.
    sysdesign_rows: Optional[list[dict]] = None
    aicoding_rows: Optional[list[dict]] = None
    hiring_recommendation: str
    # Per-skill ratings on the six-step scale; None for runs finished before the rubric.
    skill_ratings: Optional[dict[str, str]] = None


# Job-description parsing (custom company). Single LLM call turns a pasted JD into a
# prefilled interview config the user can then edit before starting.
# Kokoro voices the user can pick for Kojo before a voice round (mirrors VOICE_OPTIONS
# in the frontend's lib/voice.ts). Anything else is rejected so the client cannot push
# arbitrary strings to the TTS provider. The Fish fallback keeps its own voice.
InterviewerVoice = Literal["af_heart", "af_bella", "af_nicole", "af_sarah", "am_michael", "am_fenrir", "bf_emma", "bm_george"]


class SpeakRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=1500)
    voice: Optional[InterviewerVoice] = None


class JDParseRequest(BaseModel):
    jd_text: str = Field(..., min_length=20, max_length=20000)
    # The topic ids available in the frontend taxonomy, so the model maps suggestions
    # onto real catalog topics rather than inventing labels. Optional: the backend also
    # snaps returned topics via lc_taxonomy.canonical_topic.
    available_topics: list[str] = Field(default_factory=list)
    provider: Optional[str] = Field(default=None)


class JDParseResponse(BaseModel):
    company_name: str = ""
    role_focus: str = ""
    culture: str = ""
    seniority: str = "intern"        # one of intern | junior | mid | senior
    suggested_topics: list[str] = Field(default_factory=list)  # canonical taxonomy ids
