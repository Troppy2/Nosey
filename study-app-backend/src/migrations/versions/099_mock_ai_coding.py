"""mock interview assisted coding round

Revision ID: 099_mock_ai_coding
Revises: 098_mock_sysdesign
"""
from alembic import op
import sqlalchemy as sa


revision = "099_mock_ai_coding"
down_revision = "098_mock_sysdesign"
branch_labels = None
depends_on = None

_COLUMNS = ("aicoding_task", "aicoding_result")


def upgrade() -> None:
    for name in _COLUMNS:
        op.add_column("mock_interview_sessions", sa.Column(name, sa.Text(), nullable=True))


def downgrade() -> None:
    for name in reversed(_COLUMNS):
        op.drop_column("mock_interview_sessions", name)
