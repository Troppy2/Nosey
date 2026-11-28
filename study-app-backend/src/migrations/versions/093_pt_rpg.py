"""093 pt_rpg

Pattern Trails RPG layer (spec: .claude/plans/specs/spec-pattern-trails-rpg.md,
section 5). Content: pt_topics.boss_key, pt_subtopics.enemy_key / round_plan_json /
gate_pattern, and pt_path_problems (each path's real problem pool). Per user:
pt_user_pool (Kojo-made problems), pt_fights (one open fight per user and path,
partial unique index), pt_fight_rounds, pt_players, pt_xp_events (one payment per
source), pt_inventory (helpers) and pt_unlocks (cosmetics and characters). Items,
cosmetics and characters are registry keys (rpg_items.py), so new ones need no
migration. pt_steps stays until fights replace it in the frontend.

Revision ID: 093_pt_rpg  (10 chars; rule 7a caps ids at 32)
Revises: 092_pattern_trails
Create Date: 2026-11-28
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "093_pt_rpg"
down_revision = "092_pattern_trails"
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


def _user_id() -> sa.Column:
    return sa.Column("user_id", _ID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)


def _subtopic_id() -> sa.Column:
    return sa.Column("subtopic_id", _ID, sa.ForeignKey("pt_subtopics.id", ondelete="CASCADE"), nullable=False)


def upgrade() -> None:
    with op.batch_alter_table("pt_topics") as batch:
        batch.add_column(sa.Column("boss_key", sa.String(60), nullable=True))
    with op.batch_alter_table("pt_subtopics") as batch:
        batch.add_column(sa.Column("enemy_key", sa.String(60), nullable=True))
        batch.add_column(sa.Column("round_plan_json", sa.Text(), nullable=False, server_default="[]"))
        batch.add_column(sa.Column("gate_pattern", sa.String(120), nullable=True))

    op.create_table(
        "pt_path_problems",
        _id(),
        _subtopic_id(),
        sa.Column("problem_slug", sa.String(200), nullable=False),
        sa.Column("difficulty", sa.String(20), nullable=False),
        sa.Column("time_limit_s", sa.Integer(), nullable=True),
        *_timestamps(),
        sa.UniqueConstraint("subtopic_id", "problem_slug", name="uq_pt_path_problems"),
    )
    op.create_index("ix_pt_path_problems_subtopic_id", "pt_path_problems", ["subtopic_id"])

    op.create_table(
        "pt_user_pool",
        _id(),
        _user_id(),
        _subtopic_id(),
        sa.Column("problem_slug", sa.String(200), nullable=False),
        sa.Column("difficulty", sa.String(20), nullable=False),
        sa.Column("source", sa.String(20), nullable=False, server_default="kojo"),
        *_timestamps(),
        sa.UniqueConstraint("user_id", "subtopic_id", "problem_slug", name="uq_pt_user_pool"),
    )
    op.create_index("ix_pt_user_pool_user_id", "pt_user_pool", ["user_id"])

    op.create_table(
        "pt_fights",
        _id(),
        _user_id(),
        _subtopic_id(),
        sa.Column("round_plan_json", sa.Text(), nullable=False),
        sa.Column("round_index", sa.Integer(), nullable=False),
        sa.Column("hearts", sa.Integer(), nullable=False),
        sa.Column("max_hearts", sa.Integer(), nullable=False),
        sa.Column("shield", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("character_key", sa.String(60), nullable=False),
        sa.Column("refight", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("current_problem_slug", sa.String(200), nullable=True),
        sa.Column("current_difficulty", sa.String(20), nullable=True),
        sa.Column("current_time_limit_s", sa.Integer(), nullable=True),
        sa.Column("round_submits", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("round_best_pct", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("extra_time_s", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("round_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("retreats", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("defeated_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
    )
    op.create_index("ix_pt_fights_user_id", "pt_fights", ["user_id"])
    op.create_index(
        "uq_pt_fights_open",
        "pt_fights",
        ["user_id", "subtopic_id"],
        unique=True,
        postgresql_where=sa.text("defeated_at IS NULL"),
        sqlite_where=sa.text("defeated_at IS NULL"),
    )

    op.create_table(
        "pt_fight_rounds",
        _id(),
        sa.Column("fight_id", _ID, sa.ForeignKey("pt_fights.id", ondelete="CASCADE"), nullable=False),
        _user_id(),
        sa.Column("round_index", sa.Integer(), nullable=False),
        sa.Column("problem_slug", sa.String(200), nullable=False),
        sa.Column("difficulty", sa.String(20), nullable=False),
        sa.Column("result", sa.String(10), nullable=False),
        sa.Column("seconds", sa.Integer(), nullable=True),
        sa.Column("first_try", sa.Boolean(), nullable=True),
        sa.Column("over_time", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("xp", sa.Integer(), nullable=False, server_default="0"),
        *_timestamps(),
    )
    op.create_index("ix_pt_fight_rounds_fight_id", "pt_fight_rounds", ["fight_id"])
    op.create_index("ix_pt_fight_rounds_user_id", "pt_fight_rounds", ["user_id"])

    op.create_table(
        "pt_players",
        _id(),
        sa.Column("user_id", _ID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("xp", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("rounds_won", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("first_try_wins", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("character_key", sa.String(60), nullable=False, server_default="kojo"),
        sa.Column("rounds_since_drop", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("drop_rotation", sa.Integer(), nullable=False, server_default="0"),
        *_timestamps(),
    )

    op.create_table(
        "pt_xp_events",
        _id(),
        _user_id(),
        sa.Column("source_kind", sa.String(30), nullable=False),
        sa.Column("source_id", sa.String(120), nullable=False),
        sa.Column("xp", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("user_id", "source_kind", "source_id", name="uq_pt_xp_events_source"),
    )
    op.create_index("ix_pt_xp_events_user_id", "pt_xp_events", ["user_id"])

    op.create_table(
        "pt_inventory",
        _id(),
        _user_id(),
        sa.Column("item_key", sa.String(60), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
        *_timestamps(),
        sa.UniqueConstraint("user_id", "item_key", name="uq_pt_inventory"),
    )
    op.create_index("ix_pt_inventory_user_id", "pt_inventory", ["user_id"])

    op.create_table(
        "pt_unlocks",
        _id(),
        _user_id(),
        sa.Column("item_key", sa.String(60), nullable=False),
        sa.Column("unlocked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("equipped", sa.Boolean(), nullable=False, server_default=sa.false()),
        *_timestamps(),
        sa.UniqueConstraint("user_id", "item_key", name="uq_pt_unlocks"),
    )
    op.create_index("ix_pt_unlocks_user_id", "pt_unlocks", ["user_id"])


def downgrade() -> None:
    op.drop_table("pt_unlocks")
    op.drop_table("pt_inventory")
    op.drop_table("pt_xp_events")
    op.drop_table("pt_players")
    op.drop_table("pt_fight_rounds")
    op.drop_index("uq_pt_fights_open", table_name="pt_fights")
    op.drop_table("pt_fights")
    op.drop_table("pt_user_pool")
    op.drop_table("pt_path_problems")
    with op.batch_alter_table("pt_subtopics") as batch:
        batch.drop_column("gate_pattern")
        batch.drop_column("round_plan_json")
        batch.drop_column("enemy_key")
    with op.batch_alter_table("pt_topics") as batch:
        batch.drop_column("boss_key")
