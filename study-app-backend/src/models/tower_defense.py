"""Tower Defense: a Learning mode where flashcard answers pay for towers that keep the
Pattern Trails monsters away from Kojo's cat food.

Spec: .claude/plans/specs/todo-tower-defense.md, section 0. The game itself runs in
the browser; the server keeps one row per finished run, the player's milestone
counters, the best wave per board, earned cosmetics and drawn characters. Boards,
towers and cosmetics are registry keys (services/tower_defense/registry.py), so new
ones need no migration. XP goes to the shared Pattern Trails ledger (pt_xp_events).
"""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from src.models.base import BIGINT_ID, Base, TimestampMixin

_USER_FK = "users.id"


class TDCharacter(Base, TimestampMixin):
    """A character the user drew in the pixel editor. Private to its owner."""

    __tablename__ = "td_characters"

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey(_USER_FK, ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(24), nullable=False)
    # Rows of palette characters joined by "\n" (registry.CHAR_ROWS x registry.CHAR_COLS).
    pixels: Mapped[str] = mapped_column(Text, nullable=False)
    # {"head": [x, y], "neck": [x, y], "paw": [x, y]}: where cosmetics are drawn.
    pins_json: Mapped[str] = mapped_column(Text, nullable=False)


class TDPlayer(Base, TimestampMixin):
    """Milestone counters (cosmetic unlocks), what is equipped and who you play as."""

    __tablename__ = "td_players"

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey(_USER_FK, ondelete="CASCADE"), nullable=False, unique=True
    )
    total_right: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    bosses_beaten: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    best_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    best_clean_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    decks_reviewed: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    # Null = Kojo. Cleared by the service when the character is deleted.
    character_id: Mapped[Optional[int]] = mapped_column(
        BIGINT_ID, ForeignKey("td_characters.id", ondelete="SET NULL"), nullable=True
    )
    equip_head: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    equip_neck: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    equip_paw: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)


class TDBoardProgress(Base, TimestampMixin):
    """Best wave on one board, over every folder. Drives board and tower unlocks."""

    __tablename__ = "td_board_progress"
    __table_args__ = (UniqueConstraint("user_id", "board", name="uq_td_board_progress"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey(_USER_FK, ondelete="CASCADE"), nullable=False, index=True
    )
    board: Mapped[str] = mapped_column(String(20), nullable=False)
    best_wave: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


class TDUnlock(Base, TimestampMixin):
    """A Tower Defense cosmetic the user has earned. Sticky once written."""

    __tablename__ = "td_unlocks"
    __table_args__ = (UniqueConstraint("user_id", "item_key", name="uq_td_unlocks"),)

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey(_USER_FK, ondelete="CASCADE"), nullable=False, index=True
    )
    item_key: Mapped[str] = mapped_column(String(60), nullable=False)
    unlocked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class TDRun(Base, TimestampMixin):
    """One finished game. Posted once by the client; `client_run_id` makes a retry
    return the saved run instead of paying XP twice."""

    __tablename__ = "td_runs"
    __table_args__ = (
        UniqueConstraint("user_id", "client_run_id", name="uq_td_runs_client"),
        Index("ix_td_runs_user_folder_created", "user_id", "folder_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BIGINT_ID, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey(_USER_FK, ondelete="CASCADE"), nullable=False, index=True
    )
    folder_id: Mapped[int] = mapped_column(
        BIGINT_ID, ForeignKey("folders.id", ondelete="CASCADE"), nullable=False, index=True
    )
    client_run_id: Mapped[str] = mapped_column(String(64), nullable=False)
    board: Mapped[str] = mapped_column(String(20), nullable=False)
    result: Mapped[str] = mapped_column(String(10), nullable=False)  # "lost" | "stopped"
    reviewed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    waves_cleared: Mapped[int] = mapped_column(Integer, nullable=False)
    review_waves: Mapped[int] = mapped_column(Integer, nullable=False)
    cards_answered: Mapped[int] = mapped_column(Integer, nullable=False)
    right: Mapped[int] = mapped_column(Integer, nullable=False)
    best_streak: Mapped[int] = mapped_column(Integer, nullable=False)
    clean_streak: Mapped[int] = mapped_column(Integer, nullable=False)
    accuracy: Mapped[float] = mapped_column(Float, nullable=False)
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    missed_card_ids_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]", server_default="[]")
    character_id: Mapped[Optional[int]] = mapped_column(BIGINT_ID, nullable=True)  # snapshot, no FK
    cosmetics_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]", server_default="[]")
    day: Mapped[str] = mapped_column(String(10), nullable=False)  # user's local YYYY-MM-DD (XP cap)
    xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
