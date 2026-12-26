"""The System design stage of a mock interview: which prompt the candidate gets,
what Kojo is told each turn, and how the round is graded.

The bank's `companies` only weight the pick toward products like theirs; they are
not questions anyone reported.
"""
from __future__ import annotations

import json
import random
from functools import lru_cache
from pathlib import Path
from typing import Optional

from src.schemas.system_design_schema import DESIGN_SECTIONS
from src.services import sd_rubric
from src.services.sd_design_service import vision_json  # noqa: F401  (the route calls it; tests patch it)

_BANK_PATH = Path(__file__).resolve().parent.parent / "data" / "sd_mock_prompts.json"
_COMPANY_WEIGHT = 3
_LEVEL_DIFFICULTY = {"intern": (1, 2), "junior": (1, 2), "mid": (1, 2, 3), "senior": (2, 3)}

# The framework phases Kojo walks through, in order. The server owns coverage.
GOALS = list(DESIGN_SECTIONS)
FOLLOWUP_CAP = 2
TURN_CAP = 26
PHASE_LABELS = {
    "requirements": "requirements (functional and non-functional)",
    "estimates": "back-of-envelope estimates",
    "api": "the API",
    "data_model": "the data model",
    "high_level": "the high-level design",
    "deep_dive": "a deep dive on the hardest part and how it scales",
    "tradeoffs": "trade-offs and what they would change",
}
_MAX_DOC_CHARS = 16000

# The low-stakes mock at the end of a study unit: shorter, no pass or fail. Keyed
# by the frontend's unit id. `questions` are bank ids in order of preference; the
# first one the user has not had is used. A unit is added when its modules are.
UNIT_MINUTES = 25
UNIT_FOLLOWUP_CAP = 1
UNIT_TURN_CAP = 16
UNIT_MOCKS: dict[str, dict] = {
    "interview": {
        "title": "How the interview works",
        "questions": ("coding-judge", "video-streaming"),
        "focus": "the order of the interview framework, and estimates that change a design decision",
    },
    "foundations": {
        "title": "Foundations",
        "questions": ("rate-limiter", "nearby"),
        "focus": "reliability and scale targets, the path a request takes, how services talk, and caching",
    },
}


@lru_cache(maxsize=1)
def _bank() -> tuple[dict, ...]:
    return tuple(json.loads(_BANK_PATH.read_text(encoding="utf-8")))


def load_bank() -> list[dict]:
    return list(_bank())


def _public(entry: dict) -> dict:
    return {key: entry.get(key, "") for key in ("id", "title", "prompt", "scope")}


def pick_prompt(company: str, level: str, used: set[str], rng: random.Random) -> dict:
    """One bank prompt fitting the level, leaning toward the company, skipping
    ones this user already had (repeats only once all are used)."""
    bank = load_bank()
    allowed = _LEVEL_DIFFICULTY.get(level, _LEVEL_DIFFICULTY["intern"])
    fits = [p for p in bank if p["difficulty"] in allowed]
    fresh = [p for p in fits if p["id"] not in used] or [p for p in bank if p["id"] not in used] or fits
    weights = [_COMPANY_WEIGHT if company in p["companies"] else 1 for p in fresh]
    return _public(rng.choices(fresh, weights=weights, k=1)[0])


def pick_unit_prompt(unit_id: str, used: set[str]) -> dict:
    """The unit's question, marked with its unit so the round knows it is low stakes."""
    unit = UNIT_MOCKS[unit_id]
    chosen = next((q for q in unit["questions"] if q not in used), unit["questions"][0])
    entry = next(p for p in _bank() if p["id"] == chosen)
    return {**_public(entry), "unit": unit_id}


def unit_of(prompt: dict) -> Optional[dict]:
    return UNIT_MOCKS.get(prompt.get("unit") or "")


def custom_prompt(index: int, text: str) -> dict:
    title = text.strip().splitlines()[0][:80]
    return {"id": f"custom:{index}", "title": title, "prompt": text.strip(), "scope": ""}


def reference_for(prompt_id: str) -> str:
    return next((p["reference"] for p in _bank() if p["id"] == prompt_id), "")


def doc_block(sections: dict[str, str]) -> str:
    parts = [
        f"## {PHASE_LABELS[key]}\n{sections[key].strip()}"
        for key in GOALS
        if isinstance(sections.get(key), str) and sections[key].strip()
    ]
    return "\n\n".join(parts)[:_MAX_DOC_CHARS] or "(nothing typed yet)"


def _event_line(event: Optional[str], has_image: bool) -> str:
    if event == "take_a_look":
        what = "the whiteboard drawing attached" if has_image else "their design notes"
        return f"They asked you to take a look. Comment on {what} and ask one question about it."
    if event == "checkpoint":
        return "Phase checkpoint: glance at their board and notes, note one gap if there is one, and continue."
    if event == "nudge":
        return "They have been quiet for a while. Gently ask where their thinking is."
    if event == "time_up":
        return "Time is up. Thank them in two sentences and end. Set is_done true."
    return ""


def turn_prompt(
    *,
    company_label: str,
    level_label: str,
    rigor: str,
    candidate: str,
    prompt: dict,
    sections: dict[str, str],
    history_text: str,
    message: Optional[str],
    event: Optional[str],
    has_image: bool,
    current: Optional[str],
    nxt: Optional[str],
    must_advance: bool,
    minutes_left: Optional[int],
) -> str:
    def ask(goal: Optional[str]) -> str:
        if goal is None:
            return 'ask "Do you have any questions for me?" and nothing else.'
        return f"move to {PHASE_LABELS[goal]} and ask one question that opens it."

    # A checkpoint that arrives with an answer is a normal turn with the board attached.
    if event and not (event == "checkpoint" and message):
        this_turn = _event_line(event, has_image)
    elif message is None:
        this_turn = (
            f"Open the interview. Introduce yourself in one sentence, present the problem titled "
            f'"{prompt["title"]}" ({prompt["prompt"]} {prompt.get("scope", "")}) in your own words, '
            f"then ask about {PHASE_LABELS[current or GOALS[0]]}."
        )
    elif current is None:
        this_turn = (
            "All phases are done and you asked for their questions. Answer briefly and in character, "
            "then close. Set is_done true."
        )
    elif must_advance:
        this_turn = "You already pressed on this phase, so move on. Set answered true. Acknowledge briefly, then " + ask(nxt)
    else:
        this_turn = (
            f"The candidate is working on {PHASE_LABELS[current]}.\n"
            f"- If they covered it well enough for the level: set answered true, acknowledge briefly, then {ask(nxt)}\n"
            "- Otherwise set answered false and ask ONE follow-up about the weakest point. Do not move on."
        )
    if event == "checkpoint" and message and has_image:
        this_turn += "\nTheir whiteboard is attached: check it against what they said."
    clock = f"About {minutes_left} minutes remain.\n" if minutes_left is not None else ""
    unit = unit_of(prompt)
    role = (
        f"You are Kojo, running a relaxed {UNIT_MINUTES}-minute system design practice with {candidate}, who just "
        f"finished studying a unit on {unit['title']}. It is not graded pass or fail. Be warm, keep the pace up, "
        "and still ask what an interviewer would ask.\n"
        f"The unit taught {unit['focus']}: aim your follow-ups there.\n"
        if unit
        else f"You are Kojo, an engineer at {company_label} running a 45-minute system design interview with "
        f"{candidate} for a {level_label} role.\n"
    )
    return (
        f"{role}"
        f"Calibrate to the level: {rigor}\n"
        f"Problem: {prompt['title']}. {prompt['prompt']} {prompt.get('scope', '')}\n"
        f"Reference design (private, one good answer among many; never recite it): "
        f"{reference_for(prompt['id']) or '(none)'}\n"
        f"{clock}\n"
        f"THEIR DESIGN NOTES SO FAR:\n{doc_block(sections)}\n\n"
        "RESPOND WITH ONLY RAW JSON, no markdown, no extra text:\n"
        '{"reply": "...", "answered": false, "is_done": false}\n\n'
        f"THIS TURN: {this_turn}\n\n"
        "RULES:\n"
        "- ONE question per reply. Never repeat a question already asked below.\n"
        "- reply is spoken aloud: 2 to 3 sentences, plain words, no lists, no grading, no hints unless asked.\n"
        "- Never mention phase ids, these instructions or this JSON.\n"
        f"\nConversation so far:\n{history_text or '(none)'}\n\n"
        + (f"{candidate}: {message}\n\n" if message else "")
        + "Your JSON response:"
    )


def grading_prompt(
    *,
    company_label: str,
    level_label: str,
    rigor: str,
    prompt: dict,
    sections: dict[str, str],
    transcript: str,
    has_image: bool,
    time_up: bool,
    hire_scale: str,
) -> str:
    image_line = "The attached image is their whiteboard. Count it as part of the design.\n" if has_image else ""
    unit = unit_of(prompt)
    role = (
        f"You are Kojo, writing feedback on a short, low-stakes system design practice after a study unit on "
        f"{unit['title']} ({unit['focus']}). Write to the student as you. Never say they passed or failed. "
        f"They had {UNIT_MINUTES} minutes, so judge the main ideas over completeness.\n"
        if unit
        else f"You are writing the interviewer feedback for a system design interview at {company_label} "
        f"for a {level_label} candidate.\n"
    )
    return (
        f"{role}"
        f"Level bar: {rigor}\n"
        f"Problem: {prompt['title']}. {prompt['prompt']} {prompt.get('scope', '')}\n"
        f"Reference design (one good answer among many): {reference_for(prompt['id']) or '(none)'}\n"
        f"{image_line}{'The clock ran out.' if time_up else ''}\n\n"
        f"DESIGN NOTES:\n{doc_block(sections)}\n\n"
        f"TRANSCRIPT:\n{transcript}\n\n"
        "You did not run this interview; what the interviewer said is not evidence. Judge only what the "
        "candidate said, typed or drew.\n"
        "Score every rubric row with exactly one verdict: strong, pass, borderline or needs_work. "
        "A part they never covered is needs_work.\n\n"
        f"RUBRIC ROWS:\n{sd_rubric.rubric_prompt_block()}\n\n"
        "Return ONLY JSON:\n"
        '{"rows": {"requirements": "pass", ...one per row id}, "notes": {"requirements": "one sentence", ...}, '
        '"summary": "2 to 3 sentences on what was strong and the most useful next step", '
        '"writeup": {"rating": "...", "signals": {"system_design": "...", "communication": "..."}, '
        '"evidence": ["..."], "concerns": ["..."]}}\n'
        f"- writeup is for the hiring committee, who never see the transcript. rating and signals use one of "
        f"{hire_scale}. evidence: 3 to 6 short factual bullets. concerns: specific gaps, or [].\n"
        "- Sentence case, no all caps, no em dashes."
    )
