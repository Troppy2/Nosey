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
from src.services.sd_rubric import ROW_IDS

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


def _load_focus(path: Path, modules: Mapping[str, tuple[str, ...]]) -> Mapping[str, tuple[str, ...]]:
    """Which rubric rows a module's mini design is graded on. A module with a
    design part and no entry here is graded on the whole rubric (a case study)."""
    raw = json.loads(path.read_text(encoding="utf-8"))
    focus: dict[str, tuple[str, ...]] = {}
    for concept_id, rows in (raw.get("focus") or {}).items():
        if "design" not in modules.get(concept_id, ()):
            raise ValueError(f"sd_module_parts.json: {concept_id} has a focus but no design part")
        unknown = set(rows) - set(ROW_IDS)
        if unknown or not rows:
            raise ValueError(f"sd_module_parts.json: {concept_id} focus is empty or names unknown rows {sorted(unknown)}")
        focus[concept_id] = tuple(row_id for row_id in ROW_IDS if row_id in rows)
    return MappingProxyType(focus)


MODULE_PARTS: Mapping[str, tuple[str, ...]] = _load(_MANIFEST_PATH)
DESIGN_FOCUS: Mapping[str, tuple[str, ...]] = _load_focus(_MANIFEST_PATH, MODULE_PARTS)


def design_focus(concept_id: str) -> tuple[str, ...] | None:
    """The rows this module's design is graded on, or None for the whole rubric.
    Read from the server's manifest, never from the client."""
    return DESIGN_FOCUS.get(concept_id)


def required_parts(concept_id: str) -> tuple[str, ...]:
    """The parts that must be done for this module to count as complete."""
    return MODULE_PARTS.get(concept_id, LEGACY_PARTS)
