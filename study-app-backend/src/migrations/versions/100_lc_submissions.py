"""KojoCode submissions saved on the server (result, code, Kojo's feedback)

Revision ID: 100_lc_submissions
Revises: 099_mock_ai_coding
"""
from alembic import op
import sqlalchemy as sa


revision = "100_lc_submissions"
down_revision = "099_mock_ai_coding"
branch_labels = None
depends_on = None

_ID = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    op.create_table(
        "lc_submissions",
        sa.Column("id", _ID, primary_key=True, autoincrement=True),
        sa.Column("user_id", _ID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("problem_slug", sa.String(length=200), nullable=False),
        sa.Column("test_run_id", _ID, sa.ForeignKey("lc_test_runs.id", ondelete="SET NULL"), nullable=True),
        sa.Column("passed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("verdict", sa.String(length=80), nullable=False),
        sa.Column("cases_passed", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("cases_total", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("runtime_ms", sa.Float(), nullable=True),
        sa.Column("elapsed_ms", sa.Integer(), nullable=True),
        sa.Column("result", sa.Text(), nullable=False),
        sa.Column("hidden_seed", _ID, nullable=True),
        sa.Column("code", sa.Text(), nullable=False, server_default=""),
        sa.Column("language", sa.String(length=20), nullable=False, server_default="python"),
        sa.Column("feedback", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index(
        "ix_lc_submissions_user_slug_created", "lc_submissions", ["user_id", "problem_slug", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_lc_submissions_user_slug_created", table_name="lc_submissions")
    op.drop_table("lc_submissions")
