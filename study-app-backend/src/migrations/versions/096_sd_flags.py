"""096 sd_flags

"Flag this" reports on System Design modules. The built-in curriculum is drafted
by Claude and checked against the source books rather than reviewed up front, so
the learner flags anything that looks wrong while studying, and these rows are
read back through the MCP tool list_sd_flags.

Revision ID: 096_sd_flags  (12 chars; rule 7a caps ids at 32)
Revises: 095_tower_defense
Create Date: 2026-12-09
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "096_sd_flags"
down_revision = "095_tower_defense"
branch_labels = None
depends_on = None

_ID = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    op.create_table(
        "sd_flags",
        sa.Column("id", _ID, primary_key=True, autoincrement=True),
        sa.Column("user_id", _ID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("concept_id", sa.String(80), nullable=False),
        sa.Column("part", sa.String(20), nullable=True),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("resolved", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_sd_flags_user_id", "sd_flags", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_sd_flags_user_id", table_name="sd_flags")
    op.drop_table("sd_flags")
