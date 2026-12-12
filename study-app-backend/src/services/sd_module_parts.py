"""Which parts each System Design module has, so completion counts only those.

Content is bundled with the frontend, but completion feeds the solve ledger, so
the server cannot take the client's word for which parts a module has (a client
could claim a one-part module and self-award it). The manifest lives here, in
`src/data/sd_module_parts.json`, and a frontend test keeps it in step with the
bundled content.

Read-only module-level data, loaded once: not service state.
"""
from __future__ import annotations

import json
from pathlib import Path
from types import MappingProxyType
from typing import Mapping

from src.schemas.system_design_schema import LEGACY_PARTS, SUB_MODULES

_MANIFEST_PATH = Path(__file__).resolve().parent.parent / "data" / "sd_module_parts.json"


def _load(path: Path) -> Mapping[str, tuple[str, ...]]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    modules: dict[str, tuple[str, ...]] = {}
    for concept_id, parts in (raw.get("modules") or {}).items():
        unknown = set(parts) - set(SUB_MODULES)
        if unknown:
            raise ValueError(f"sd_module_parts.json: {concept_id} lists unknown parts {sorted(unknown)}")
        if "quiz" not in parts or "notes" not in parts:
            raise ValueError(f"sd_module_parts.json: {concept_id} must include notes and quiz")
        # Display order, whatever order the file lists them in.
        modules[concept_id] = tuple(name for name in SUB_MODULES if name in parts)
    return MappingProxyType(modules)


MODULE_PARTS: Mapping[str, tuple[str, ...]] = _load(_MANIFEST_PATH)


def required_parts(concept_id: str) -> tuple[str, ...]:
    """The parts that must be done for this module to count as complete."""
    return MODULE_PARTS.get(concept_id, LEGACY_PARTS)
