"""094 lc_solve_events

The solve ledger behind the KojoCode daily tally (lc_activity_dates.count): one row per
counted solve on the user's local day, unique on (user, day, kind, ref), so a problem
counts once per day however many places it is passed in, and a finished mock interview
or System Design topic counts once. Before this the client pushed its own tally and the
server added its own +1s, so a Pattern Trails round counted twice.

Revision ID: 094_lc_solve_events  (19 chars; rule 7a caps ids at 32)
Revises: 093_pt_rpg
Create Date: 2026-11-28
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "094_lc_solve_events"
down_revision = "093_pt_rpg"
branch_labels = None
depends_on = None

_ID = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    op.create_table(
        "lc_solve_events",
        sa.Column("id", _ID, primary_key=True, autoincrement=True),
        sa.Column("user_id", _ID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.String(10), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("ref", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("user_id", "day", "kind", "ref", name="uq_lc_solve_events"),
    )
    op.create_index("ix_lc_solve_events_user_day", "lc_solve_events", ["user_id", "day"])


def downgrade() -> None:
    op.drop_index("ix_lc_solve_events_user_day", table_name="lc_solve_events")
    op.drop_table("lc_solve_events")
