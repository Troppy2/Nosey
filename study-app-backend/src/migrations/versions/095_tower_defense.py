"""095 tower_defense

Tower Defense Learning mode (spec: .claude/plans/specs/todo-tower-defense.md, section 0):
td_characters (drawn in the pixel editor, max 3 per user), td_players (milestone
counters, equipped cosmetics, active character), td_board_progress (best wave per
board), td_unlocks (earned cosmetics, sticky) and td_runs (one row per finished game,
unique on the client's run id so a retry never pays XP twice). Boards, towers and
cosmetics are registry keys (services/tower_defense/registry.py).

Revision ID: 095_tower_defense  (17 chars; rule 7a caps ids at 32)
Revises: 094_lc_solve_events
Create Date: 2026-12-02
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "095_tower_defense"
down_revision = "094_lc_solve_events"
branch_labels = None
depends_on = None

_ID = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def _id() -> sa.Column:
    return sa.Column("id", _ID, primary_key=True, autoincrement=True)


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    ]


def _user_id(**kwargs) -> sa.Column:
    return sa.Column("user_id", _ID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, **kwargs)


def _count(name: str) -> sa.Column:
    return sa.Column(name, sa.Integer(), nullable=False, server_default="0")


def upgrade() -> None:
    op.create_table(
        "td_characters",
        _id(),
        _user_id(),
        sa.Column("name", sa.String(24), nullable=False),
        sa.Column("pixels", sa.Text(), nullable=False),
        sa.Column("pins_json", sa.Text(), nullable=False),
        *_timestamps(),
    )
    op.create_index("ix_td_characters_user_id", "td_characters", ["user_id"])

    op.create_table(
        "td_players",
        _id(),
        _user_id(unique=True),
        _count("total_right"),
        _count("bosses_beaten"),
        _count("best_streak"),
        _count("best_clean_streak"),
        _count("decks_reviewed"),
        sa.Column("character_id", _ID, sa.ForeignKey("td_characters.id", ondelete="SET NULL"), nullable=True),
        sa.Column("equip_head", sa.String(60), nullable=True),
        sa.Column("equip_neck", sa.String(60), nullable=True),
        sa.Column("equip_paw", sa.String(60), nullable=True),
        *_timestamps(),
    )

    op.create_table(
        "td_board_progress",
        _id(),
        _user_id(),
        sa.Column("board", sa.String(20), nullable=False),
        _count("best_wave"),
        *_timestamps(),
        sa.UniqueConstraint("user_id", "board", name="uq_td_board_progress"),
    )
    op.create_index("ix_td_board_progress_user_id", "td_board_progress", ["user_id"])

    op.create_table(
        "td_unlocks",
        _id(),
        _user_id(),
        sa.Column("item_key", sa.String(60), nullable=False),
        sa.Column("unlocked_at", sa.DateTime(timezone=True), nullable=False),
        *_timestamps(),
        sa.UniqueConstraint("user_id", "item_key", name="uq_td_unlocks"),
    )
    op.create_index("ix_td_unlocks_user_id", "td_unlocks", ["user_id"])

    op.create_table(
        "td_runs",
        _id(),
        _user_id(),
        sa.Column("folder_id", _ID, sa.ForeignKey("folders.id", ondelete="CASCADE"), nullable=False),
        sa.Column("client_run_id", sa.String(64), nullable=False),
        sa.Column("board", sa.String(20), nullable=False),
        sa.Column("result", sa.String(10), nullable=False),
        sa.Column("reviewed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("waves_cleared", sa.Integer(), nullable=False),
        sa.Column("review_waves", sa.Integer(), nullable=False),
        sa.Column("cards_answered", sa.Integer(), nullable=False),
        sa.Column("right", sa.Integer(), nullable=False),
        sa.Column("best_streak", sa.Integer(), nullable=False),
        sa.Column("clean_streak", sa.Integer(), nullable=False),
        sa.Column("accuracy", sa.Float(), nullable=False),
        sa.Column("score", sa.Integer(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=False),
        sa.Column("missed_card_ids_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("character_id", _ID, nullable=True),
        sa.Column("cosmetics_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("day", sa.String(10), nullable=False),
        _count("xp"),
        *_timestamps(),
        sa.UniqueConstraint("user_id", "client_run_id", name="uq_td_runs_client"),
    )
    op.create_index("ix_td_runs_user_id", "td_runs", ["user_id"])
    op.create_index("ix_td_runs_folder_id", "td_runs", ["folder_id"])
    op.create_index("ix_td_runs_user_folder_created", "td_runs", ["user_id", "folder_id", "created_at"])


def downgrade() -> None:
    op.drop_table("td_runs")
    op.drop_table("td_unlocks")
    op.drop_table("td_board_progress")
    op.drop_table("td_players")
    op.drop_table("td_characters")
