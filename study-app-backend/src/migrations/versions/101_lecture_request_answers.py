"""Lecture requests can be answered: a reason, when, and whether the asker saw it

Revision ID: 101_lecture_request_answers
Revises: 100_lc_submissions
"""
from alembic import op
import sqlalchemy as sa


revision = "101_lecture_request_answers"
down_revision = "100_lc_submissions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("lc_lecture_requests", sa.Column("reason", sa.String(length=200), nullable=True))
    op.add_column("lc_lecture_requests", sa.Column("resolved_at", sa.DateTime(), nullable=True))
    op.add_column("lc_lecture_requests", sa.Column("seen_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("lc_lecture_requests", "seen_at")
    op.drop_column("lc_lecture_requests", "resolved_at")
    op.drop_column("lc_lecture_requests", "reason")
