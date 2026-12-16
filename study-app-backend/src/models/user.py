from __future__ import annotations

import json
from datetime import date, datetime
from typing import Optional, TYPE_CHECKING

from sqlalchemy import Boolean, Date, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.models.base import BIGINT_ID, Base, TimestampMixin

if TYPE_CHECKING:
    from src.models.flashcard import Flashcard, FlashcardAttempt
    from src.models.folder import Folder
    from src.models.kojo_conversation import KojoConversation
    from src.models.lc_sync import (
        LCActivityDate,
        LCBankProblem,
        LCCodeWorkspace,
        LCCustomProblem,
        LCDrillSchedule,
        LCPrepBank,
        LCProgress,
        LCProblemNote,
        LCSolutionArticle,
        LCStreakChallenge,
        LCStruggleEvent,
        LCSubmission,
        LCTestRun,
    )
    from src.models.job_description import UserJobDescription
    from src.models.mock_interview import MockInterviewSession
    from src.models.slash_command import SlashCommand
    from src.models.study_plan import StudyPlan
    from src.models.system_design import SDConceptProgress, SDQuizAttempt, SDSubmission
    from src.models.user_attempt import UserAttempt


DEFAULT_DASHBOARD_WIDGETS = ["review_these", "weak_spots"]
KNOWN_DASHBOARD_WIDGETS = frozenset({"review_these", "weak_spots", "study_plan"})


def parse_dashboard_widgets(raw: Optional[str]) -> list[str]:
    """Decode User.dashboard_widgets into exactly 2 unique known widget keys."""
    if not raw:
        return list(DEFAULT_DASHBOARD_WIDGETS)
    try:
        value = json.loads(raw)
        if isinstance(value, list) and len(value) == 2 and len(set(value)) == 2:
            if all(isinstance(k, str) and k in KNOWN_DASHBOARD_WIDGETS for k in value):
                return value
    except Exception:
        pass
    return list(DEFAULT_DASHBOARD_WIDGETS)


def parse_tours_seen(raw: Optional[str]) -> list[str]:
    """Decode User.tours_seen. Anything unreadable counts as nothing seen."""
    if not raw:
        return []
    try:
        value = json.loads(raw)
    except ValueError:
        return []
    return [item for item in value if isinstance(item, str)] if isinstance(value, list) else []


class User(Base, TimestampMixin):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    google_id: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    full_name: Mapped[Optional[str]] = mapped_column(String(255))
    profile_picture_url: Mapped[Optional[str]] = mapped_column(Text)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, server_default="false")
    is_beta: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, server_default="false")
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, server_default="false")
    admin_session_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    date_of_birth: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    age: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # What the user asked to be called, if anything. Deliberately NOT a
    # rewrite of full_name: create_or_update() overwrites full_name from the
    # Google profile on every single sign-in, so a preferred name stored there
    # would silently revert the next time the user logged in. NULL means "no
    # preference", and display falls back to full_name.
    preferred_name: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    # Server-side record that the first-run walkthrough was finished or skipped.
    # localStorage alone could not carry this: it is per-browser, so a cleared
    # cache, a second device, or a guest promoting to a real account all made
    # the walkthrough reappear for someone who had already done it.
    onboarding_completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    # JSON array of page-tour ids (e.g. ["folders", "create-test"]) the user
    # has already been shown. Text rather than a JSON column to match the other
    # JSON-in-Text fields. NULL means none seen. On the account for the same
    # reason as onboarding_completed_at: a per-browser flag replays every tour
    # on a new device.
    tours_seen: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Ordered list of exactly 2 of ["review_these", "weak_spots", "study_plan"].
    # NULL falls back to DEFAULT_DASHBOARD_WIDGETS.
    dashboard_widgets: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # GH #173. A set banned_at locks the account out of every route (see
    # get_current_user). banned_by is the admin's user id, NULL for an
    # automatic ban by moderation.
    banned_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    ban_reason: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    banned_by: Mapped[Optional[int]] = mapped_column(BIGINT_ID, nullable=True)
    # Last X-Device-Id seen, so a ban can also refuse guest sign-ups from that
    # browser. A weak signal (clearing storage resets it), on purpose cheap.
    last_device_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    # The one resume a user keeps for mock interviews: the extracted text (the
    # file itself is never stored) that the ATS screen can reuse instead of an
    # upload every run. All three are deferred: the auth lookup on every request
    # never selects them (no 12k-char pull, and a deploy that lands before
    # migration 089 cannot break sign-in). Read them with an explicit column
    # select (services/resume_service.load_saved_resume), never by attribute access.
    saved_resume_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True, deferred=True)
    saved_resume_file_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, deferred=True)
    saved_resume_updated_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, deferred=True)

    folders: Mapped[list[Folder]] = relationship(
        "Folder", back_populates="user", cascade="all, delete-orphan"
    )
    user_attempts: Mapped[list[UserAttempt]] = relationship(
        "UserAttempt", back_populates="user", cascade="all, delete-orphan"
    )
    flashcard_attempts: Mapped[list[FlashcardAttempt]] = relationship(
        "FlashcardAttempt", back_populates="user", cascade="all, delete-orphan"
    )
    study_plans: Mapped[list[StudyPlan]] = relationship(
        "StudyPlan", back_populates="user", cascade="all, delete-orphan"
    )
    kojo_conversations: Mapped[list[KojoConversation]] = relationship(
        "KojoConversation", back_populates="user", cascade="all, delete-orphan"
    )
    slash_commands: Mapped[list[SlashCommand]] = relationship(
        "SlashCommand", back_populates="user", cascade="all, delete-orphan"
    )
    lc_progress: Mapped[list[LCProgress]] = relationship(
        "LCProgress", back_populates="user", cascade="all, delete-orphan"
    )
    lc_activity_dates: Mapped[list[LCActivityDate]] = relationship(
        "LCActivityDate", back_populates="user", cascade="all, delete-orphan"
    )
    lc_code_workspaces: Mapped[list[LCCodeWorkspace]] = relationship(
        "LCCodeWorkspace", back_populates="user", cascade="all, delete-orphan"
    )
    lc_problem_notes: Mapped[list[LCProblemNote]] = relationship(
        "LCProblemNote", back_populates="user", cascade="all, delete-orphan"
    )
    lc_custom_problems: Mapped[list[LCCustomProblem]] = relationship(
        "LCCustomProblem", back_populates="user", cascade="all, delete-orphan"
    )
    lc_streak_challenges: Mapped[list[LCStreakChallenge]] = relationship(
        "LCStreakChallenge", back_populates="user", cascade="all, delete-orphan"
    )
    lc_struggle_events: Mapped[list[LCStruggleEvent]] = relationship(
        "LCStruggleEvent", back_populates="user", cascade="all, delete-orphan"
    )
    lc_prep_banks: Mapped[list[LCPrepBank]] = relationship(
        "LCPrepBank", back_populates="user", cascade="all, delete-orphan"
    )
    lc_drill_schedule: Mapped[list[LCDrillSchedule]] = relationship(
        "LCDrillSchedule", back_populates="user", cascade="all, delete-orphan"
    )
    lc_test_runs: Mapped[list[LCTestRun]] = relationship(
        "LCTestRun", back_populates="user", cascade="all, delete-orphan"
    )
    lc_submissions: Mapped[list[LCSubmission]] = relationship(
        "LCSubmission", back_populates="user", cascade="all, delete-orphan"
    )
    lc_solution_articles: Mapped[list[LCSolutionArticle]] = relationship(
        "LCSolutionArticle", back_populates="user", cascade="all, delete-orphan"
    )
    sd_concept_progress: Mapped[list[SDConceptProgress]] = relationship(
        "SDConceptProgress", back_populates="user", cascade="all, delete-orphan"
    )
    sd_submissions: Mapped[list[SDSubmission]] = relationship(
        "SDSubmission", back_populates="user", cascade="all, delete-orphan"
    )
    sd_quiz_attempts: Mapped[list[SDQuizAttempt]] = relationship(
        "SDQuizAttempt", back_populates="user", cascade="all, delete-orphan"
    )
    mock_interview_sessions: Mapped[list[MockInterviewSession]] = relationship(
        "MockInterviewSession", back_populates="user", cascade="all, delete-orphan"
    )
    job_descriptions: Mapped[list[UserJobDescription]] = relationship(
        "UserJobDescription", back_populates="user", cascade="all, delete-orphan"
    )

    @property
    def flashcards(self) -> list[Flashcard]:
        return [card for folder in self.folders for card in folder.flashcards]

    def __repr__(self) -> str:
        return f"User(id={self.id!r}, email={self.email!r})"
