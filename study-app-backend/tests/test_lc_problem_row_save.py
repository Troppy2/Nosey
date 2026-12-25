"""Saving a workspace or notes twice at once must not 500 (unique row per problem)."""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from sqlalchemy import select

from src.models.lc_sync import LCCodeWorkspace
from src.routes.leetcode import _save_problem_row
from tests.test_mcp_connector import client, seeded  # noqa: F401  (fixtures)


@pytest.mark.asyncio
async def test_save_creates_then_overwrites(client) -> None:  # noqa: F811
    for path, body, field in (
        ("workspace", {"workspace": {"tabs": [1]}}, "workspace"), ("workspace", {"workspace": {"tabs": [2]}}, "workspace"),
        ("notes", {"notes": "one"}, "notes"), ("notes", {"notes": "two"}, "notes"),
    ):
        assert (await client.put(f"/leetcode/{path}/two-sum", json=body)).status_code == 204
        assert (await client.get(f"/leetcode/{path}/two-sum")).json()[field] == body[field]


@pytest.mark.asyncio
async def test_losing_a_race_updates_the_winner(db_session_maker, seeded, monkeypatch) -> None:  # noqa: F811
    user_id = seeded["beta"].id
    async with db_session_maker() as session:
        await _save_problem_row(session, LCCodeWorkspace, user_id, "two-sum", workspace_json="winner")
    async with db_session_maker() as session:
        real, calls = session.execute, []

        async def execute(statement, *args, **kwargs):
            calls.append(statement)
            # The first look happened before the other save landed.
            return SimpleNamespace(rowcount=0) if len(calls) == 1 else await real(statement, *args, **kwargs)

        monkeypatch.setattr(session, "execute", execute)
        await _save_problem_row(session, LCCodeWorkspace, user_id, "two-sum", workspace_json="later")
    async with db_session_maker() as session:
        assert (await session.execute(select(LCCodeWorkspace.workspace_json))).scalars().all() == ["later"]
