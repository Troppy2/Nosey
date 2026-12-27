from __future__ import annotations

from typing import TYPE_CHECKING, Optional
from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.models.base import BIGINT_ID, Base, TimestampMixin

if TYPE_CHECKING:
    from src.models.user import User


class LCProgress(Base, TimestampMixin):
    __tablename__ = "lc_progress"
    __table_args__ = (UniqueConstraint("user_id", "problem_slug", name="uq_lc_progress_user_problem"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    done: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # When the problem was first completed (done flipped to true). Kept across
    # un-toggles so the completed-questions history keeps the original solve time.
    solved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped[User] = relationship("User", back_populates="lc_progress")

    def __repr__(self) -> str:
        return f"LCProgress(user_id={self.user_id!r}, slug={self.problem_slug!r}, done={self.done!r})"


class LCActivityDate(Base):
    __tablename__ = "lc_activity_dates"
    __table_args__ = (UniqueConstraint("user_id", "activity_date", name="uq_lc_activity_user_date"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    activity_date: Mapped[str] = mapped_column(String(10), nullable=False)  # YYYY-MM-DD
    # Number of problems solved on this date. The row's existence still means "active
    # that day" (streaks and the heatmap read that), count is the per-day tally on top.
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")

    user: Mapped[User] = relationship("User", back_populates="lc_activity_dates")

    def __repr__(self) -> str:
        return f"LCActivityDate(user_id={self.user_id!r}, date={self.activity_date!r}, count={self.count!r})"


class LCSolveEvent(Base):
    """One counted solve on the user's local day: the ledger behind lc_activity_dates.count.

    kind is "problem" (ref = problem slug; any pass in the editor, a bank, a drill pass or
    a Pattern Trails round), "mock" (ref = mock interview session id) or "sd_topic" (ref =
    System Design concept id, when all its sub-modules are done). The unique key makes a
    problem count once per day however many places it is passed in (user, 2026-11-28).
    Written only through services/solve_ledger.py."""

    __tablename__ = "lc_solve_events"
    __table_args__ = (
        UniqueConstraint("user_id", "day", "kind", "ref", name="uq_lc_solve_events"),
        Index("ix_lc_solve_events_user_day", "user_id", "day"),
    )

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    day: Mapped[str] = mapped_column(String(10), nullable=False)  # YYYY-MM-DD, the user's local day
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    ref: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    def __repr__(self) -> str:
        return f"LCSolveEvent(user_id={self.user_id!r}, day={self.day!r}, kind={self.kind!r}, ref={self.ref!r})"


class LCCodeWorkspace(Base, TimestampMixin):
    __tablename__ = "lc_code_workspaces"
    __table_args__ = (UniqueConstraint("user_id", "problem_slug", name="uq_lc_workspace_user_problem"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    workspace_json: Mapped[str] = mapped_column(Text, nullable=False)

    user: Mapped[User] = relationship("User", back_populates="lc_code_workspaces")

    def __repr__(self) -> str:
        return f"LCCodeWorkspace(user_id={self.user_id!r}, slug={self.problem_slug!r})"


class LCProblemNote(Base, TimestampMixin):
    __tablename__ = "lc_problem_notes"
    __table_args__ = (UniqueConstraint("user_id", "problem_slug", name="uq_lc_note_user_problem"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")

    user: Mapped[User] = relationship("User", back_populates="lc_problem_notes")

    def __repr__(self) -> str:
        return f"LCProblemNote(user_id={self.user_id!r}, slug={self.problem_slug!r})"


class LCCustomProblem(Base, TimestampMixin):
    """A user-authored LeetCode-style problem. Slug is client-generated (custom-<uuid>)
    so it never collides with official slugs and the existing slug-keyed progress,
    workspace, and notes sync all work for it without any extra wiring."""

    __tablename__ = "lc_custom_problems"
    __table_args__ = (
        UniqueConstraint("user_id", "slug", name="uq_lc_custom_user_slug"),
        # At most one Daily KojoCode problem per user per calendar day. Partial so it
        # never constrains ordinary user-authored rows (their daily_date is NULL).
        Index(
            "uq_lc_custom_daily_per_user",
            "user_id",
            "daily_date",
            unique=True,
            postgresql_where=text("source = 'daily_kojo'"),
            sqlite_where=text("source = 'daily_kojo'"),
        ),
    )

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    slug: Mapped[str] = mapped_column(String(200), nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    topic: Mapped[str] = mapped_column(String(120), nullable=False, default="unknown")
    # Finer technique(s) under the topic (e.g. "BFS" for a graph problem), comma-
    # separated like topic. Nullable: predates the taxonomy for older rows, backfilled
    # by the classify-only "Regenerate topics" pass. See services/lc_taxonomy.py.
    subtopic: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    difficulty: Mapped[str] = mapped_column(String(20), nullable=False, default="unknown")
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    url: Mapped[str] = mapped_column(Text, nullable=False, default="")
    starter_code: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # JSON array of {input_text, output_text, explanation_text} objects.
    test_cases_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    # Soft-archive: hidden from the active list but kept (with its progress and
    # workspace) so the user can restore it later instead of losing it to a delete.
    is_archived: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # 'user' for a user-authored problem, 'daily_kojo' for a generated Daily KojoCode
    # problem. daily_date (YYYY-MM-DD) is the calendar day a daily problem is for and
    # is NULL for everything else; together they drive the one-per-day partial index.
    source: Mapped[str] = mapped_column(String(20), nullable=False, default="user", server_default="user")
    daily_date: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)

    user: Mapped[User] = relationship("User", back_populates="lc_custom_problems")

    def __repr__(self) -> str:
        return f"LCCustomProblem(user_id={self.user_id!r}, slug={self.slug!r})"


class LCStreakChallenge(Base, TimestampMixin):
    """One active streak-rescue challenge per user. Created when the user's streak
    reaches zero (and they have a prior streak). Completing it before expiry
    bridges the gap in their activity dates so the streak is preserved."""

    __tablename__ = "lc_streak_challenges"

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped[User] = relationship("User", back_populates="lc_streak_challenges")

    def __repr__(self) -> str:
        return f"LCStreakChallenge(user_id={self.user_id!r}, slug={self.problem_slug!r})"


class LCStruggleEvent(Base):
    """A single struggle signal (timer expiry, hint used, or failed grade). The
    weakness scorer aggregates the last few days of these directly, so there is no
    rollup table. Topic is a client-sent category id string (the backend owns no
    problem catalog to derive it from)."""

    __tablename__ = "lc_struggle_events"
    __table_args__ = (Index("ix_lc_struggle_events_user_occurred", "user_id", "occurred_at"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    topic: Mapped[str] = mapped_column(String(120), nullable=False)
    # Finer technique under the topic (e.g. "BFS"). Nullable so old rows and clients
    # that don't send it degrade to pure topic-level scoring. See services/lc_taxonomy.py.
    subtopic: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    # timer_expiry | hint_used | failed_grade
    event_type: Mapped[str] = mapped_column(String(20), nullable=False)
    # Nullable: only needed so the failed_grade/timer_expiry auto-add-drill hook
    # (step 7) has a problem to key the new drill row on.
    problem_slug: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    user: Mapped[User] = relationship("User", back_populates="lc_struggle_events")

    def __repr__(self) -> str:
        return f"LCStruggleEvent(user_id={self.user_id!r}, topic={self.topic!r}, type={self.event_type!r})"


class LCPrepBank(Base, TimestampMixin):
    """A user-curated bank of problems for a prep target (e.g. a company onsite).
    Only one bank per user is active at a time; that invariant lives in the service
    layer (query-then-deactivate), not in a DB constraint, mirroring how the one
    active streak challenge is enforced."""

    __tablename__ = "lc_prep_banks"

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    target: Mapped[str] = mapped_column(String(200), nullable=False, default="", server_default="")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    user: Mapped[User] = relationship("User", back_populates="lc_prep_banks")
    problems: Mapped[list[LCBankProblem]] = relationship(
        "LCBankProblem", back_populates="bank", cascade="all, delete-orphan"
    )

    def __repr__(self) -> str:
        return f"LCPrepBank(user_id={self.user_id!r}, name={self.name!r}, active={self.is_active!r})"


class LCBankProblem(Base):
    """A problem slug held in a prep bank. Works uniformly for catalog slugs and
    custom-* slugs, so there is no FK to a problems table (there isn't one)."""

    __tablename__ = "lc_bank_problems"
    __table_args__ = (UniqueConstraint("bank_id", "problem_slug", name="uq_lc_bank_problem"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    bank_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("lc_prep_banks.id", ondelete="CASCADE"), nullable=False, index=True
    )
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    added_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # When the user solved it IN this bank. Banks are cold interview practice, so
    # a problem solved before it was added still starts not done here; the global
    # lc_progress.done flag is separate and untouched. Null = not done in this bank.
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    bank: Mapped[LCPrepBank] = relationship("LCPrepBank", back_populates="problems")

    def __repr__(self) -> str:
        return f"LCBankProblem(bank_id={self.bank_id!r}, slug={self.problem_slug!r})"


class LCDrillSchedule(Base, TimestampMixin):
    """A spaced-repetition drill: one problem worked through up to three passes with
    expanding intervals (min 24h between passes). completed_at is set once pass 3
    clears; the row is kept after that for history and streak/heatmap credit rather
    than deleted."""

    __tablename__ = "lc_drill_schedule"
    __table_args__ = (UniqueConstraint("user_id", "problem_slug", name="uq_lc_drill_user_problem"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    current_pass: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    next_due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # auto (created from a struggle signal) | manual (user added it)
    added_from: Mapped[str] = mapped_column(String(10), nullable=False, default="auto")
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped[User] = relationship("User", back_populates="lc_drill_schedule")

    def __repr__(self) -> str:
        return f"LCDrillSchedule(user_id={self.user_id!r}, slug={self.problem_slug!r}, pass={self.current_pass!r})"


class LCTestRun(Base):
    """One code-run against a problem's test cases. The scorers read these directly:
    the count per problem drives the weakness grace period, passed runs both reduce
    weakness and feed the improvement pass-rate trend. topic and difficulty are
    client-sent (the backend owns no catalog to derive them from)."""

    __tablename__ = "lc_test_runs"
    __table_args__ = (Index("ix_lc_test_runs_user_run_at", "user_id", "run_at"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    topic: Mapped[str] = mapped_column(String(120), nullable=False)
    # Finer technique under the topic (e.g. "BFS"). Nullable so old rows and clients
    # that don't send it degrade to pure topic-level scoring. See services/lc_taxonomy.py.
    subtopic: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    difficulty: Mapped[str] = mapped_column(String(20), nullable=False, default="unknown")
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    run_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    user: Mapped[User] = relationship("User", back_populates="lc_test_runs")

    def __repr__(self) -> str:
        return f"LCTestRun(user_id={self.user_id!r}, slug={self.problem_slug!r}, passed={self.passed!r})"


class LCSubmission(Base):
    """One Submit in the KojoCode editor, kept so the Submissions tab shows its result,
    code and Kojo's feedback on any device. The newest 10 per (user, problem) are kept.
    lc_test_runs stays the scorer's table; test_run_id links the row this Submit wrote."""

    __tablename__ = "lc_submissions"
    __table_args__ = (Index("ix_lc_submissions_user_slug_created", "user_id", "problem_slug", "created_at"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    test_run_id: Mapped[Optional[int]] = mapped_column(
        BIGINT_ID, ForeignKey("lc_test_runs.id", ondelete="SET NULL"), nullable=True
    )
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # The label the editor shows ("Accepted", "Wrong answer", "Runtime error", ...).
    verdict: Mapped[str] = mapped_column(String(80), nullable=False)
    cases_passed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    cases_total: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    runtime_ms: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    elapsed_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # The runner result the editor showed (JSON, each case clipped by the client).
    result: Mapped[str] = mapped_column(Text, nullable=False)
    # Part C (hidden tests): replays the exact failing case.
    hidden_seed: Mapped[Optional[int]] = mapped_column(BIGINT_ID, nullable=True)
    code: Mapped[str] = mapped_column(Text, nullable=False, default="")
    language: Mapped[str] = mapped_column(String(20), nullable=False, default="python")
    # Written by /leetcode/grade itself, so it lands even if the page closed mid-grade.
    feedback: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    user: Mapped[User] = relationship("User", back_populates="lc_submissions")

    def __repr__(self) -> str:
        return f"LCSubmission(user_id={self.user_id!r}, slug={self.problem_slug!r}, verdict={self.verdict!r})"


class LCSolutionArticle(Base, TimestampMixin):
    """A cached KojoCode solution write-up for a custom problem. Built lazily by an
    LLM the first time the user opens the solution reveal, then kept forever so it
    is never regenerated (saving tokens). approach_rank 1 is the optimal approach
    (the only one prebuilt); ranks 2/3 are reserved for alternate approaches the
    user can request later. Keyed per user because custom-* slugs are per user."""

    __tablename__ = "lc_solution_articles"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "problem_slug", "approach_rank", name="uq_lc_solution_user_problem_rank"
        ),
    )

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    # 1 = optimal (the only rank generated up front). 2/3 reserved for alternates.
    approach_rank: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    title: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    # Short prose explaining the optimal approach.
    approach_summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # Runnable `class Solution` Python so the client visualizer can trace it.
    solution_code: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # JSON array of {line, comment} annotations keyed to solution_code lines.
    code_comments_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    time_complexity: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    space_complexity: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    complexity_explanation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # Video-style walkthrough JSON (see services/solution_walkthrough.py). Null on rows
    # made before it existed; those are rebuilt on the next open.
    walkthrough_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    user: Mapped[User] = relationship("User", back_populates="lc_solution_articles")

    def __repr__(self) -> str:
        return f"LCSolutionArticle(user_id={self.user_id!r}, slug={self.problem_slug!r}, rank={self.approach_rank!r})"


class LCWalkthroughAudio(Base, TimestampMixin):
    """Kojo's recorded narration for one walkthrough in one voice: every spoken line,
    made in a single pass with that voice only, so playback never mixes voices and
    never re-pays for TTS. Keyed by a hash of the exact lines so an edited script
    records fresh. clips_json is a JSON list of base64 mp3 clips, one per line."""

    __tablename__ = "lc_walkthrough_audio"
    __table_args__ = (
        UniqueConstraint("user_id", "problem_slug", "voice", "lines_hash", name="uq_lc_walkthrough_audio"),
    )

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    voice: Mapped[str] = mapped_column(String(40), nullable=False)
    lines_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    clips_json: Mapped[str] = mapped_column(Text, nullable=False)
    # Bumped when the recording is served; idle rows are purged (services/audio_cache.py).
    last_used_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), nullable=False, index=True)

    def __repr__(self) -> str:
        return f"LCWalkthroughAudio(user_id={self.user_id!r}, slug={self.problem_slug!r}, voice={self.voice!r})"


class LCLecture(Base, TimestampMixin):
    """A Kojo pattern lecture (prefix sum, union find, Dijkstra...): theory, how to spot
    it, a template, and a worked catalog problem, played by the walkthrough player.
    Shared by every user. Written by an admin's MCP connector (no Nosey LLM call);
    `source` is "curated" for the built-in catalog or "community" for user requests."""

    __tablename__ = "lc_lectures"

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(120), nullable=False, unique=True)
    category: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    summary: Mapped[str] = mapped_column(String(400), nullable=False, server_default="")
    problem_slug: Mapped[str] = mapped_column(String(200), nullable=False)
    source: Mapped[str] = mapped_column(String(20), nullable=False, server_default="curated")
    lecture_json: Mapped[str] = mapped_column(Text, nullable=False)
    author_id: Mapped[Optional[int]] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    def __repr__(self) -> str:
        return f"LCLecture(slug={self.slug!r})"


class LCLectureRequest(Base, TimestampMixin):
    """A user asking for a lecture on a topic Kojo does not teach yet. One row per asker;
    rows sharing `normalized` are answered together (services/lecture_requests.py)."""

    __tablename__ = "lc_lecture_requests"

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    topic: Mapped[str] = mapped_column(String(120), nullable=False)
    normalized: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    category: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="pending")  # pending | done | rejected
    lecture_slug: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    # Why it was declined; the asker reads it.
    reason: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    # When the asker opened the answer. NULL with an answer means "tell them".
    seen_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class LCLectureAudio(Base, TimestampMixin):
    """Recorded narration for a lecture in one voice, shared by every user (lectures
    are shared). Same contract as LCWalkthroughAudio: one voice, keyed by lines hash."""

    __tablename__ = "lc_lecture_audio"
    __table_args__ = (UniqueConstraint("lecture_slug", "voice", "lines_hash", name="uq_lc_lecture_audio"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    lecture_slug: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    voice: Mapped[str] = mapped_column(String(40), nullable=False)
    lines_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    clips_json: Mapped[str] = mapped_column(Text, nullable=False)
    # Bumped when the recording is served; idle rows are purged (services/audio_cache.py).
    last_used_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), nullable=False, index=True)
