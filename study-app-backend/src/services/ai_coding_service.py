from __future__ import annotations

import json
import random
from functools import lru_cache
from pathlib import Path

_BANK_PATH = Path(__file__).resolve().parent.parent / "data" / "mock_ai_tasks.json"


@lru_cache(maxsize=1)
def _bank() -> tuple[dict, ...]:
    return tuple(json.loads(_BANK_PATH.read_text(encoding="utf-8")))


def load_bank() -> list[dict]:
    return list(_bank())


def public(task: dict) -> dict:
    return {key: task[key] for key in ("id", "title", "brief", "files") if key in task}


def pick_task(used_ids: set[str], rng: random.Random) -> dict:
    bank = load_bank()
    fresh = [t for t in bank if t["id"] not in used_ids] or bank
    return rng.choice(fresh)
