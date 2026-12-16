from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, Field, field_validator

from src.schemas.mock_interview_schema import InterviewerVoice


class LeetCodeExample(BaseModel):
    index: int
    input_text: str
    output_text: str
    explanation_text: Optional[str] = None


class LeetCodeTopicTag(BaseModel):
    name: str
    slug: str


class LeetCodeProblemResponse(BaseModel):
    title: str
    title_slug: str
    difficulty: str
    content_html: str
    examples: list[LeetCodeExample]
    example_testcases: list[str]
    python_snippet: Optional[str] = None
    topic_tags: list[LeetCodeTopicTag]


class LeetCodeHintRequest(BaseModel):
    title_slug: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    message: str = Field(..., min_length=1, max_length=2500)
    user_code: str = Field(default="", max_length=20000)
    provider: Optional[str] = Field(default=None)
    beta_enabled: bool = Field(default=False)
    # For user-authored custom problems there is no official statement to fetch, so the
    # client passes the problem text directly and we skip the LeetCode GraphQL call.
    statement: str = Field(default="", max_length=20000)
    # Category id string for struggle-event logging (client owns the topic taxonomy).
    topic: str = Field(..., min_length=1, max_length=120)
    # Finer technique under the topic (e.g. "BFS"), for subtopic-level weakness.
    subtopic: Optional[str] = Field(default=None, max_length=120)


class LeetCodeHintResponse(BaseModel):
    response: str
    flagged_uncertain: bool = False


class LeetCodeGradeRequest(BaseModel):
    title_slug: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    user_code: str = Field(default="", max_length=20000)
    test_results: str = Field(..., max_length=5000, description="JSON-serialized test case results")
    all_passed: bool = Field(default=False)
    provider: Optional[str] = Field(default=None)
    # See LeetCodeHintRequest.statement: lets custom problems be graded without a fetch.
    statement: str = Field(default="", max_length=20000)
    # Category id string for struggle-event logging (client owns the topic taxonomy).
    topic: str = Field(..., min_length=1, max_length=120)
    # Finer technique under the topic (e.g. "BFS"), for subtopic-level weakness.
    subtopic: Optional[str] = Field(default=None, max_length=120)
    # The saved Submit this grade belongs to: /grade writes the feedback onto it.
    submission_id: Optional[int] = Field(default=None)


class LeetCodeGradeResponse(BaseModel):
    feedback: str
    flagged_uncertain: bool = False


class LeetCodeComplexityCheckRequest(BaseModel):
    title_slug: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    user_code: str = Field(default="", max_length=20000)
    time_claim: str = Field(default="", max_length=200)
    time_reasoning: str = Field(default="", max_length=4000)
    space_claim: str = Field(default="", max_length=200)
    space_reasoning: str = Field(default="", max_length=4000)
    provider: Optional[str] = Field(default=None)
    # See LeetCodeHintRequest.statement: lets custom problems be graded without a fetch.
    statement: str = Field(default="", max_length=20000)
    # Category id string for weakness-signal logging (client owns the topic taxonomy).
    topic: str = Field(..., min_length=1, max_length=120)
    # Finer technique under the topic (e.g. "BFS"), for subtopic-level weakness.
    subtopic: Optional[str] = Field(default=None, max_length=120)


class LeetCodeComplexityCheckResponse(BaseModel):
    actual_time_complexity: str
    actual_space_complexity: str
    time_correct: bool
    space_correct: bool
    feedback: str
    confidence: float = 0.0
    flagged_uncertain: bool = False


# ── LeetCode sync (progress / activity / workspace) ──────────────────────────

class LCProgressResponse(BaseModel):
    progress: dict[str, bool]
    activity_dates: list[str]
    # Per-day solved tally keyed by YYYY-MM-DD. Every date in activity_dates has an
    # entry here (at least 1); clients that ignore it still get the day-level list.
    activity_counts: dict[str, int] = Field(default_factory=dict)
    # First-solve timestamp (ISO) per problem slug. Only present for problems solved
    # after the solved_at migration; older solves are omitted (no recorded time).
    solved_at: dict[str, str] = Field(default_factory=dict)


class LCProgressSyncRequest(BaseModel):
    progress: dict[str, bool] = Field(default_factory=dict)
    activity_dates: list[str] = Field(default_factory=list)
    activity_counts: dict[str, int] = Field(default_factory=dict)


class LCSolveRequest(BaseModel):
    """One pass in the editor (any context: list, bank, drill pass, trail)."""

    problem_slug: str = Field(min_length=1, max_length=200, pattern=r"^[a-z0-9][a-z0-9-]*$")
    tz_offset_minutes: int = Field(default=0, ge=-14 * 60, le=14 * 60)


class LCSolveResponse(BaseModel):
    counted: bool  # False: this problem already counted today
    day: str
    today_count: int


class LCWorkspaceResponse(BaseModel):
    workspace: Optional[Any] = None


class LCWorkspacesResponse(BaseModel):
    workspaces: dict[str, Any] = Field(default_factory=dict)


class LCWorkspaceSyncRequest(BaseModel):
    workspace: Any = Field(...)

class LCNotesSyncRequest(BaseModel):
    notes: str = Field(default="", max_length=10000)


class LCNotesResponse(BaseModel):
    notes: str = ""


# ── Custom (user-authored) LeetCode problems ─────────────────────────────────

_ALLOWED_DIFFICULTIES = {"Easy", "Medium", "Hard", "unknown"}


class LCCustomTestCase(BaseModel):
    input_text: str = Field(default="", max_length=4000)
    output_text: str = Field(default="", max_length=4000)
    explanation_text: Optional[str] = Field(default=None, max_length=4000)


class LCCustomProblemBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=300)
    topic: str = Field(default="unknown", max_length=120)
    # Finer technique(s) under the topic, comma-separated (e.g. "BFS"). Optional.
    subtopic: Optional[str] = Field(default=None, max_length=120)
    difficulty: str = Field(default="unknown", max_length=20)
    description: str = Field(default="", max_length=20000)
    url: str = Field(default="", max_length=2000)
    starter_code: str = Field(default="", max_length=20000)
    test_cases: list[LCCustomTestCase] = Field(default_factory=list)
    is_archived: bool = Field(default=False)

    def normalized_difficulty(self) -> str:
        return self.difficulty if self.difficulty in _ALLOWED_DIFFICULTIES else "unknown"


class LCCustomProblemSyncRequest(LCCustomProblemBase):
    """Upsert payload for a single custom problem (keyed by slug in the URL)."""


class LCCustomProblemResponse(LCCustomProblemBase):
    slug: str
    # How the problem came to exist: "user" for a hand-written one, "daily_kojo" for a
    # generated Daily KojoCode problem, "streak_rescue" for a Save My Streak problem.
    # The client filters generated rows out of the Custom Questions list on this, so it
    # has to travel on the wire, not just live in the DB.
    source: str = "user"
    daily_date: Optional[str] = None


class LCCustomProblemListResponse(BaseModel):
    problems: list[LCCustomProblemResponse] = Field(default_factory=list)


class LCReclassifyResponse(BaseModel):
    """Result of the one-time "Regenerate topics" backfill: how many stored custom
    problems had their topic + subtopic (re)classified."""

    updated: int = 0


class LCGenerateCustomProblemRequest(BaseModel):
    """The user pastes a function (or any code) and optionally a short hint of intent.
    The AI fills in the rest: title, topic, difficulty, a written walkthrough, worked
    examples, and runnable test cases."""

    code: str = Field(default="", max_length=20000)
    hint: str = Field(default="", max_length=2000)
    provider: Optional[str] = Field(default=None)


class LCGenerateCustomProblemsStreamRequest(BaseModel):
    """Streaming batch: the client sends the resolved topic labels, a difficulty, and how
    many problems to generate. The backend makes ONE streaming LLM call and streams each
    finished problem back as an SSE event. Count is capped server-side."""

    topics: list[str] = Field(default_factory=list, max_length=20)
    difficulty: str = Field(default="any", max_length=20)
    count: int = Field(default=3, ge=1, le=6)
    provider: Optional[str] = Field(default=None)


class LCGeneratedCustomProblem(BaseModel):
    title: str = ""
    topic: str = "unknown"
    subtopic: Optional[str] = None
    difficulty: str = "unknown"
    description: str = ""
    starter_code: str = ""
    test_cases: list[LCCustomTestCase] = Field(default_factory=list)
    # Kojo's own solution, used only to check in the editor that the tests run.
    reference_solution: str = ""


class LCRepairFailure(BaseModel):
    label: str = Field(default="", max_length=80)
    input: str = Field(default="", max_length=4000)
    expected: str = Field(default="", max_length=4000)
    actual: str = Field(default="", max_length=4000)
    error: str = Field(default="", max_length=4000)


class LCRepairCustomProblemRequest(BaseModel):
    problem: LCGeneratedCustomProblem
    failures: list[LCRepairFailure] = Field(default_factory=list, max_length=10)
    provider: Optional[str] = None


# ── KojoCode solution (custom-problem solution reveal) ────────────────────────

class LCSolutionCodeComment(BaseModel):
    """One annotated line of the solution: the exact source line and a plain-English
    explanation of what it does."""

    code: str = Field(default="", max_length=600)
    comment: str = Field(default="", max_length=1000)


class LCSolutionArticleRequest(BaseModel):
    provider: Optional[str] = Field(default=None)


class LCWalkthroughRequest(BaseModel):
    """Official problems send their statement (the client already loaded it); custom
    problems are read from the DB and ignore these fields."""

    provider: Optional[str] = Field(default=None)
    title: str = Field(default="", max_length=300)
    statement: str = Field(default="", max_length=30000)
    starter_code: str = Field(default="", max_length=10000)


class LCWalkthroughResponse(BaseModel):
    """Kojo's video-style solution walkthrough. `walkthrough` has the keys built by
    services/solution_walkthrough.py: title, breakdown, key_points, approaches, code,
    frames, time_complexity, space_complexity, complexity_say."""

    slug: str
    solution_code: str
    walkthrough: dict


class LCWalkthroughAudioRequest(BaseModel):
    """Every spoken line of a walkthrough, in play order, to record in one voice."""

    voice: InterviewerVoice
    lines: list[str] = Field(..., min_length=1, max_length=160)

    @field_validator("lines")
    @classmethod
    def _lines(cls, v: list[str]) -> list[str]:
        out = [line.strip()[:600] for line in v]
        if any(not line for line in out):
            raise ValueError("lines must not be empty")
        if sum(len(line) for line in out) > 40_000:
            raise ValueError("too much text to record")
        return out


class LCWalkthroughAudioResponse(BaseModel):
    voice: str
    # Base64 mp3, one per requested line, same order.
    clips: list[str]


class LCSolutionArticleResponse(BaseModel):
    """The cached KojoCode solution for a custom problem: optimal-approach write-up,
    runnable solution code (traceable by the client visualizer), per-line comments,
    and a complexity analysis."""

    slug: str
    approach_rank: int = 1
    title: str = ""
    approach_summary: str = ""
    solution_code: str = ""
    code_comments: list[LCSolutionCodeComment] = Field(default_factory=list)
    time_complexity: str = ""
    space_complexity: str = ""
    complexity_explanation: str = ""


# ── Daily KojoCode ────────────────────────────────────────────────────────────

class LCReskinRequestBase(BaseModel):
    """Shared shape for every "reskin a catalog seed into a fresh problem" request. The
    client sends the weak topic, a target difficulty, and a seed problem it picked from
    the catalog it owns (the backend has no catalog to pick one itself). Both the Daily
    KojoCode question and the Save My Streak rescue are built this way."""

    topic: Optional[str] = Field(default=None, max_length=120)
    # The weak subtopic being targeted (e.g. "BFS"); the reskin preserves it.
    subtopic: Optional[str] = Field(default=None, max_length=120)
    target_difficulty: str = Field(default="Medium", max_length=20)
    seed_slug: Optional[str] = Field(default=None, max_length=200)
    # The seed's catalog title, which is what the reskin actually works from: no problem
    # statements are stored anywhere and LeetCode can't be fetched from prod (GH #75), so
    # the model reskins from its own knowledge of the named problem. Optional purely for
    # backward compatibility, older frontend builds send only seed_slug and the backend
    # derives a rough title from it.
    seed_title: str = Field(default="", max_length=300)
    provider: Optional[str] = Field(default=None)

    def normalized_difficulty(self) -> str:
        value = (self.target_difficulty or "").strip().capitalize()
        return value if value in ("Easy", "Medium", "Hard") else "Medium"


class LCDailyProblemRequest(LCReskinRequestBase):
    """The generated problem is returned as a normal LCCustomProblemResponse and locked
    to one per calendar day. Topic and seed are required here, unlike the rescue, whose
    client can fall back to a catalog problem when it cannot pick a seed."""

    topic: str = Field(..., min_length=1, max_length=120)
    seed_slug: str = Field(..., min_length=1, max_length=200)


# ── Streak challenge (Save My Streak, beta-only) ──────────────────────────────

class LCStreakChallengeCreateRequest(LCReskinRequestBase):
    """A rescue generates a fresh problem aimed at the user's weakest area, reusing the
    Daily KojoCode reskin.

    problem_slug is the no-seed path only: it is used when the client could not pick a
    seed at all (an exhausted catalog, or an older build). It is NOT a failure fallback,
    because a challenge has no expiry and create is create-or-return, so a rescue
    silently downgraded to a catalog problem could never be regenerated. A failed
    generation raises 503 instead and the card's button retries."""

    problem_slug: Optional[str] = None


class LCStreakChallengeCompleteRequest(BaseModel):
    """The client's local calendar day. Bridging the streak gap needs it because
    lc_activity_dates is keyed on the client's local YYYY-MM-DD, not on UTC, so the
    server cannot work out which day "today" is on its own. Optional: an older build
    that posts an empty body falls back to the server's UTC day."""

    today: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class LCStreakChallengeResponse(BaseModel):
    id: int
    problem_slug: str
    expires_at: Optional[str] = None
    completed_at: Optional[str] = None
    created_at: str
    # The generated rescue problem, resolved server-side so the client can render its
    # title and difficulty without hunting for the slug in its own catalog. Null only on
    # the no-seed catalog path and on rows predating generation.
    problem: Optional[LCCustomProblemResponse] = None


# ── Struggle events + weakness scorer ─────────────────────────────────────────

class LCStruggleEventRequest(BaseModel):
    """Fired by the client's existing timer-expiry modal (it already knows the
    topic). hint_used and failed_grade events are inserted server-side by the hint
    and grade routes instead, since those already carry title_slug + topic."""

    topic: str = Field(..., min_length=1, max_length=120)
    # Finer technique under the topic (e.g. "BFS"), for subtopic-level weakness.
    subtopic: Optional[str] = Field(default=None, max_length=120)
    event_type: str = Field(default="timer_expiry", max_length=20)
    # Lets the auto-add-drill hook (step 7) key a new drill row to a problem.
    problem_slug: Optional[str] = Field(default=None, max_length=200)


class LCWeaknessTopic(BaseModel):
    topic: str
    # None on a topic-level rollup row; set on a per-subtopic row (e.g. "BFS").
    subtopic: Optional[str] = None
    level: int


class LCWeaknessResponse(BaseModel):
    topics: list[LCWeaknessTopic] = Field(default_factory=list)


class LCLessonNote(BaseModel):
    """Kojo's notes for one Pattern Trails path a problem belongs to (Solutions tab)."""

    path_slug: str
    title: str
    topic_title: str
    summary: str
    cues: list[str]
    template_code: str
    # The recorded lecture the path's lesson plays (its own or a related one), else None.
    lecture_slug: Optional[str] = None


class LCTestRunSummary(BaseModel):
    id: int
    passed: bool
    run_at: datetime


class LCTestRunRequest(BaseModel):
    """Logged each time the user runs their code against the test cases (client-side
    pyodide run). topic + difficulty are client-supplied since the backend owns no
    catalog to derive them from."""

    problem_slug: str = Field(..., min_length=1, max_length=200)
    topic: str = Field(..., min_length=1, max_length=120)
    # Finer technique under the topic (e.g. "BFS"), for subtopic-level weakness.
    subtopic: Optional[str] = Field(default=None, max_length=120)
    difficulty: str = Field(default="unknown", max_length=20)
    passed: bool = Field(default=False)
    # True when the client skipped Kojo's grade (interview realism). /grade is what logs
    # a failed run as a weakness signal, so this route logs it instead.
    grade_skipped: bool = Field(default=False)


class LCImprovementTopic(BaseModel):
    topic: str
    score: int
    reasons: list[str] = Field(default_factory=list)


class LCImprovementResponse(BaseModel):
    topics: list[LCImprovementTopic] = Field(default_factory=list)


class LCScoresResponse(BaseModel):
    """Weakness and improvement returned together so the frontend gets both in one
    GET /leetcode/weakness call."""

    weakness: LCWeaknessResponse = Field(default_factory=LCWeaknessResponse)
    improvement: LCImprovementResponse = Field(default_factory=LCImprovementResponse)


# ── Interview Prep Banks ──────────────────────────────────────────────────────

class LCPrepBankCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    target: str = Field(default="", max_length=200)


class LCPrepBankResponse(BaseModel):
    id: int
    name: str
    target: str
    is_active: bool
    problem_slugs: list[str] = Field(default_factory=list)
    # Solved inside this bank (not the global done flag). Subset of problem_slugs.
    completed_slugs: list[str] = Field(default_factory=list)
    # slug -> ISO time it was added. A fresh cold-run tab is keyed on this, so
    # removing and re-adding a problem starts a new run instead of reusing the old tab.
    added_at: dict[str, str] = Field(default_factory=dict)
    created_at: str


class LCBankAddProblemRequest(BaseModel):
    problem_slug: str = Field(..., min_length=1, max_length=200)


class LCBankCompletionRequest(BaseModel):
    done: bool


class LCBankCompletionResponse(BaseModel):
    """The banks whose completion changed, re-serialized."""

    banks: list["LCPrepBankResponse"] = Field(default_factory=list)


class LCBankBulkAddRequest(BaseModel):
    slugs: list[str] = Field(default_factory=list)


# ── 3-Pass Drill schedule ──────────────────────────────────────────────────────

class LCDrillCreateRequest(BaseModel):
    problem_slug: str = Field(..., min_length=1, max_length=200)


class LCDrillBulkDeleteRequest(BaseModel):
    slugs: list[str] = Field(..., min_length=1, max_length=500)


class LCDrillBulkDeleteResponse(BaseModel):
    deleted: int


class LCDrillAdvanceRequest(BaseModel):
    """Optional topic so the advance can log a drill_advanced_2/3/completed struggle
    event for the improvement/weakness scorers (lc_drill_schedule itself has no
    topic column). Body-less POSTs still work; the event is just skipped."""

    topic: Optional[str] = Field(default=None, max_length=120)
    # Finer technique under the topic (e.g. "BFS"), logged on the drill struggle event.
    subtopic: Optional[str] = Field(default=None, max_length=120)


class LCDrillScheduleResponse(BaseModel):
    id: int
    problem_slug: str
    current_pass: int
    next_due_at: str
    added_from: str
    completed_at: Optional[str] = None


# The runner result JSON the editor showed. The client clips each case to 2 KB; this
# caps the whole thing so one row cannot grow without bound.
LC_SUBMISSION_RESULT_MAX = 60_000


class LCSubmissionCreate(BaseModel):
    """One Submit. Also writes the scorer's lc_test_runs row (replaces /test-run for Submits)."""

    problem_slug: str = Field(..., min_length=1, max_length=200)
    topic: str = Field(..., min_length=1, max_length=120)
    subtopic: Optional[str] = Field(default=None, max_length=120)
    difficulty: str = Field(default="unknown", max_length=20)
    passed: bool = Field(default=False)
    # Interview realism skips Kojo's grade, so a failed run logs its struggle signal here.
    grade_skipped: bool = Field(default=False)
    verdict: str = Field(..., min_length=1, max_length=80)
    cases_passed: int = Field(default=0, ge=0, le=10_000)
    cases_total: int = Field(default=0, ge=0, le=10_000)
    runtime_ms: Optional[float] = Field(default=None, ge=0)
    elapsed_ms: Optional[int] = Field(default=None, ge=0)
    result: dict
    code: str = Field(default="", max_length=20000)
    language: str = Field(default="python", max_length=20)


class LCSubmissionCreated(BaseModel):
    id: int


class LCSubmissionSummary(BaseModel):
    id: int
    test_run_id: Optional[int] = None
    passed: bool
    verdict: str
    cases_passed: int
    cases_total: int
    runtime_ms: Optional[float] = None
    elapsed_ms: Optional[int] = None
    created_at: datetime
    has_feedback: bool


class LCSubmissionDetail(LCSubmissionSummary):
    result: dict
    code: str
    language: str
    feedback: Optional[str] = None
