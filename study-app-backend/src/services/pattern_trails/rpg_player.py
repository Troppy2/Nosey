"""Pattern Trails RPG player state in the database: XP, helpers, unlocks, the active
character. Thin DB helpers around the pure rules (rpg_rules.py) and the registry
(rpg_items.py), shared by the fight service and the trail service (gate and redo
rewards). Stateless functions; callers own the transaction (nothing here commits).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Iterable, Mapping, Optional

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.pattern_trail import PTGateAttempt, PTInventory, PTPlayer, PTTopic, PTUnlock, PTXPEvent
from src.services.pattern_trails import rpg_items, rpg_rules
from src.services.pattern_trails.rpg_items import Item


@dataclass
class Rewards:
    """What one action paid, for the results screen. Filled as rewards land."""

    xp: int = 0
    level_before: int = 1
    level_after: int = 1
    helpers: dict[str, int] = field(default_factory=dict)
    unlocked: list[str] = field(default_factory=list)

    @property
    def leveled_up(self) -> bool:
        return self.level_after > self.level_before


async def player(session: AsyncSession, user_id: int) -> PTPlayer:
    row = (await session.execute(select(PTPlayer).where(PTPlayer.user_id == user_id))).scalar_one_or_none()
    if row is None:
        row = PTPlayer(
            user_id=user_id, xp=0, rounds_won=0, first_try_wins=0, character_key=rpg_items.DEFAULT_CHARACTER,
            rounds_since_drop=0, drop_rotation=0,
        )
        session.add(row)
        await session.flush()
    return row


def start_rewards(row: PTPlayer) -> Rewards:
    level = rpg_rules.level_for(row.xp)
    return Rewards(level_before=level, level_after=level)


async def award_xp(
    session: AsyncSession, row: PTPlayer, rewards: Rewards, *, kind: str, source_id: str, xp: int
) -> int:
    """Pay `xp` once per (kind, source_id). A second post of the same result pays 0."""
    if xp <= 0:
        return 0
    paid = (
        await session.execute(
            select(PTXPEvent.id).where(
                PTXPEvent.user_id == row.user_id, PTXPEvent.source_kind == kind, PTXPEvent.source_id == source_id
            )
        )
    ).scalar_one_or_none()
    if paid is not None:
        return 0
    session.add(PTXPEvent(user_id=row.user_id, source_kind=kind, source_id=source_id[:120], xp=xp))
    row.xp = (row.xp or 0) + xp
    rewards.xp += xp
    rewards.level_after = rpg_rules.level_for(row.xp)
    return xp


async def inventory(session: AsyncSession, user_id: int) -> dict[str, PTInventory]:
    rows = (await session.execute(select(PTInventory).where(PTInventory.user_id == user_id))).scalars().all()
    return {r.item_key: r for r in rows}


async def add_helpers(
    session: AsyncSession, user_id: int, drops: Mapping[str, int], effects: rpg_rules.Effects, rewards: Rewards
) -> None:
    if not drops:
        return
    have = await inventory(session, user_id)
    added = rpg_rules.add_capped({k: r.count for k, r in have.items()}, drops, rpg_rules.helper_cap(effects))
    for key, n in added.items():
        if key in have:
            have[key].count += n
        else:
            session.add(PTInventory(user_id=user_id, item_key=key, count=n))
        rewards.helpers[key] = rewards.helpers.get(key, 0) + n


async def take_helper(session: AsyncSession, user_id: int, key: str) -> bool:
    """Spend one helper. One conditional UPDATE, so two requests racing for the last
    one cannot both spend it (the database decides, not a read-then-write)."""
    result = await session.execute(
        update(PTInventory)
        .where(PTInventory.user_id == user_id, PTInventory.item_key == key, PTInventory.count > 0)
        .values(count=PTInventory.count - 1)
        .execution_options(synchronize_session="fetch")
    )
    return result.rowcount == 1


async def unlock_rows(session: AsyncSession, user_id: int) -> dict[str, PTUnlock]:
    rows = (await session.execute(select(PTUnlock).where(PTUnlock.user_id == user_id))).scalars().all()
    return {r.item_key: r for r in rows}


async def bosses_beaten(session: AsyncSession, user_id: int) -> frozenset[str]:
    rows = (
        await session.execute(
            select(PTTopic.slug)
            .join(PTGateAttempt, PTGateAttempt.topic_id == PTTopic.id)
            .where(PTGateAttempt.user_id == user_id, PTGateAttempt.passed.is_(True))
        )
    ).scalars().all()
    return frozenset(rows)


async def stats(session: AsyncSession, row: PTPlayer) -> rpg_rules.PlayerStats:
    return rpg_rules.PlayerStats(
        level=rpg_rules.level_for(row.xp),
        rounds_won=row.rounds_won,
        first_try_wins=row.first_try_wins,
        bosses_beaten=await bosses_beaten(session, row.user_id),
    )


async def sync_unlocks(session: AsyncSession, row: PTPlayer, now: datetime, rewards: Optional[Rewards] = None) -> None:
    """Write a row for every approved cosmetic or character whose unlock is now met.
    Rows are sticky, so an unlock is never taken back."""
    have = await unlock_rows(session, row.user_id)
    current = await stats(session, row)
    for item in rpg_items.ITEMS:
        if item.kind == rpg_items.HELPER or not item.approved or item.key in have:
            continue
        if item.unlock.kind == "default":
            continue  # always available, no row needed
        if rpg_rules.unlock_met(item.unlock, current):
            session.add(PTUnlock(user_id=row.user_id, item_key=item.key, unlocked_at=now, equipped=False))
            if rewards is not None:
                rewards.unlocked.append(item.key)
    await session.flush()


def is_unlocked(item: Item, rows: Mapping[str, PTUnlock]) -> bool:
    return item.unlock.kind == "default" or item.key in rows


async def equipped(session: AsyncSession, user_id: int) -> list[Item]:
    rows = await unlock_rows(session, user_id)
    out: list[Item] = []
    for key, r in rows.items():
        item = rpg_items.get(key)
        if r.equipped and item is not None and item.kind == rpg_items.COSMETIC:
            out.append(item)
    return out


def character(key: Optional[str]) -> Item:
    item = rpg_items.get(key or "")
    if item is None or item.kind != rpg_items.CHARACTER:
        item = rpg_items.get(rpg_items.DEFAULT_CHARACTER)
    assert item is not None
    return item


async def effects_for(session: AsyncSession, user_id: int, character_key: Optional[str], *, boss: bool) -> rpg_rules.Effects:
    return rpg_rules.active_effects(character(character_key), await equipped(session, user_id), boss=boss)


def helper_counts(rows: Iterable[PTInventory]) -> dict[str, int]:
    return {r.item_key: r.count for r in rows}
