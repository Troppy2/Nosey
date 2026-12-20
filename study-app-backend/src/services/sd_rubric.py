"""The shared system design rubric.

One set of rows grades both a case study's "Your design" part and the System
design stage of a mock interview (spec-sd-interview-track.md, "Shared
rubric"). The frontend keeps a copy of the row ids in
data/systemDesign/rubric.ts, which links each row to the modules that teach it.

Each row is scored on the mock interview verdict ladder. Level changes how
strictly the grader reads, never the rows. Pure data and pure functions: no
state, no LLM.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Mapping

# The mock interview ladder, best first, with the points each row earns.
VERDICTS: tuple[str, ...] = ("strong", "pass", "borderline", "needs_work")
POINTS: Mapping[str, int] = {"strong": 3, "pass": 2, "borderline": 1, "needs_work": 0}


@dataclass(frozen=True)
class RubricRow:
    id: str
    label: str
    # What the grader looks for. Read by the model, shown to the learner.
    looks_for: str


ROWS: tuple[RubricRow, ...] = (
    RubricRow(
        "requirements",
        "Requirements",
        "Core functional requirements scoped to a few features, and concrete non-functional ones (scale, latency, availability, consistency).",
    ),
    RubricRow(
        "estimates",
        "Estimates",
        "The few estimates that change the design (traffic, storage, read to write ratio), with stated assumptions and units, used later.",
    ),
    RubricRow(
        "api",
        "API",
        "Endpoints that cover each functional requirement, with inputs, outputs and who calls them.",
    ),
    RubricRow(
        "data_model",
        "Data model",
        "The entities and fields the system stores, where they live, and how they are keyed for the main access patterns.",
    ),
    RubricRow(
        "high_level",
        "High-level design",
        "A working end-to-end design: the components and how a request for each functional requirement flows through them.",
    ),
    RubricRow(
        "deep_dive",
        "Deep dive and scaling",
        "Where the simple design breaks against the non-functional requirements, and concrete changes that fix it.",
    ),
    RubricRow(
        "tradeoffs",
        "Trade-offs",
        "Alternatives considered for the key choices, and why the chosen one fits these requirements.",
    ),
    RubricRow(
        "communication",
        "Communication",
        "Clear, ordered reasoning a teammate could follow; choices are explained rather than listed.",
    ),
)
ROW_IDS: tuple[str, ...] = tuple(row.id for row in ROWS)

# Pass: no row at needs_work, and at least 14 of 24 points (on average a little
# better than borderline across the board). Set 2026-12-12 while building PR 3;
# the spec left the threshold open.
PASS_TOTAL = 14
MAX_TOTAL = POINTS["strong"] * len(ROWS)


def pass_total(row_count: int) -> int:
    """The pass mark for a design graded on `row_count` rows: the full rubric's
    14 of 24 scaled down and rounded up, so a module's mini design needs the
    same "a little better than borderline" on the rows it grades."""
    if row_count >= len(ROWS):
        return PASS_TOTAL
    return -(-PASS_TOTAL * max(1, row_count) // len(ROWS))


def focus_ids(focus: Iterable[str] | None) -> tuple[str, ...]:
    """The rows a design is graded on, in rubric order. No focus, or a focus
    that names no known row, means the whole rubric."""
    wanted = set(focus or ())
    ids = tuple(row_id for row_id in ROW_IDS if row_id in wanted)
    return ids or ROW_IDS


@dataclass(frozen=True)
class RubricResult:
    rows: dict[str, str]
    total: int
    passed: bool
    verdict: str
    max_total: int = MAX_TOTAL
    pass_total: int = PASS_TOTAL


def normalize_verdict(value: object) -> str:
    text = str(value or "").strip().lower().replace(" ", "_").replace("-", "_")
    return text if text in POINTS else "needs_work"


def evaluate(row_verdicts: Mapping[str, object], focus: Iterable[str] | None = None) -> RubricResult:
    """Score a design. Missing or unknown verdicts count as needs_work, so a
    grader that skips a row can never pass the design by omission.

    `focus` limits grading to those rows (a module's mini design); the pass mark
    scales with the row count."""
    ids = focus_ids(focus)
    rows = {row_id: normalize_verdict(row_verdicts.get(row_id)) for row_id in ids}
    total = sum(POINTS[verdict] for verdict in rows.values())
    needed = pass_total(len(ids))
    passed = total >= needed and "needs_work" not in rows.values()
    return RubricResult(
        rows=rows,
        total=total,
        passed=passed,
        verdict=overall_verdict(total, passed, len(ids)),
        max_total=POINTS["strong"] * len(ids),
        pass_total=needed,
    )


def overall_verdict(total: int, passed: bool, row_count: int = len(ROWS)) -> str:
    """Map a total onto the ladder. Only a passing design can be pass or strong."""
    average = total / max(1, row_count)
    if passed:
        return "strong" if average >= 2.5 else "pass"
    return "borderline" if average >= 1 else "needs_work"


def rubric_prompt_block(focus: Iterable[str] | None = None) -> str:
    """The rows as the grader sees them (only the focus rows for a mini design)."""
    ids = set(focus_ids(focus))
    lines = [f"- {row.id} ({row.label}): {row.looks_for}" for row in ROWS if row.id in ids]
    return "\n".join(lines)
