"""mock interview system design round

Revision ID: 098_mock_sysdesign
Revises: 097_sd_design
"""
from alembic import op
import sqlalchemy as sa


revision = "098_mock_sysdesign"
down_revision = "097_sd_design"
branch_labels = None
depends_on = None

_COLUMNS = ("sysdesign_prompt", "sysdesign_questions", "sysdesign_result")


def upgrade() -> None:
    for name in _COLUMNS:
        op.add_column("mock_interview_sessions", sa.Column(name, sa.Text(), nullable=True))


def downgrade() -> None:
    for name in reversed(_COLUMNS):
        op.drop_column("mock_interview_sessions", name)
