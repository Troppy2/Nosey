"""097 sd_design

Case study "Your design" part (spec-sd-interview-track.md, PR 3): two progress
columns (design_done, design_best_score) and one row per graded attempt in
sd_design_attempts. Existing progress rows default to not done, which is right:
no module had a design part before this.

Revision ID: 097_sd_design  (13 chars; rule 7a caps ids at 32)
Revises: 096_sd_flags
Create Date: 2026-12-12
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "097_sd_design"
down_revision = "096_sd_flags"
branch_labels = None
depends_on = None

_ID = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    op.add_column(
        "sd_concept_progress",
        sa.Column("design_done", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column("sd_concept_progress", sa.Column("design_best_score", sa.Integer(), nullable=True))
    op.create_table(
        "sd_design_attempts",
        sa.Column("id", _ID, primary_key=True, autoincrement=True),
        sa.Column("user_id", _ID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("concept_id", sa.String(80), nullable=False),
        sa.Column("sections_json", sa.Text(), nullable=False, server_default="{}"),
        sa.Column("rows_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("summary", sa.Text(), nullable=False, server_default=""),
        sa.Column("total", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("passed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("verdict", sa.String(20), nullable=False, server_default="needs_work"),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_sd_design_attempts_user_id", "sd_design_attempts", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_sd_design_attempts_user_id", table_name="sd_design_attempts")
    op.drop_table("sd_design_attempts")
    op.drop_column("sd_concept_progress", "design_best_score")
    op.drop_column("sd_concept_progress", "design_done")
