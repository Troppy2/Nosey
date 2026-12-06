"""Read one circled handwritten calculation into a pad_calc expression.

Only reading happens here; pad_calc.evaluate does the math. One vision call
per engine in OCR_ENGINE_ORDER (Gemini, then Claude) (a failure moves on, never re-raised, per the
provider-loop rule). The image is never logged.
"""
from __future__ import annotations

import re
from typing import Optional

from src.config import settings
from src.services.llm_service import LLMService
from src.utils.logger import get_logger

logger = get_logger(__name__)

READ_PROMPT = """The image is a small piece of a student's handwritten scratch work that they circled.
Copy the math in it as ONE plain-text expression. Do not solve, simplify or finish it.

Write it with only: digits, decimal point, + - * / ^ ( ) , ! %, the degree sign, pi, e,
and these functions: sqrt( cbrt( abs( sin( cos( tan( asin( acos( atan( ln( log( exp( nCr(n,r) nPr(n,r)
phi(z) for a standard normal table lookup, invNorm(p) for its inverse.
Copy a written probability like P(Z<-1.2), P(Z>1.4) or P(-1<Z<2) exactly as written, with a capital Z.
Write fractions as (a)/(b), powers as a^(b), roots as sqrt(...), multiplication as *.
A cross sign between numbers is multiplication: write *, never the letter x.
A root sign covers everything under its bar: if the bar spans a fraction, write sqrt((a)/(b)).
A fraction bar covers everything above and below it: (top)/(bottom), keep every part of a bottom like 12/sqrt(36).
The capital Greek Phi is written phi.
Keep any letters or variables exactly as written (x, y, n). Keep every = sign and any label before it (z =, z_1 =, mu =).

Reply with the expression alone on one line, no words, no code fences.
If there is no math to read, or it is illegible, reply exactly: NONE"""


def _clean(raw: str) -> Optional[str]:
    text = (raw or "").strip().strip("`").strip()
    line = next((ln.strip() for ln in text.splitlines() if ln.strip()), "")
    line = re.sub(r"^(expression|answer)\s*:\s*", "", line, flags=re.I).strip().strip("$").strip()
    if not line or line.upper() == "NONE":
        return None
    return line[:200]


async def read_expression(image_b64: str) -> tuple[Optional[str], bool]:
    """Returns (expression or None, whether any engine answered)."""
    llm = LLMService()
    # Same order as handwriting OCR (OCR_ENGINE_ORDER, Gemini first by default):
    # on a handwriting eval Gemini read 41/48 to Claude Haiku's 33/48, and
    # Claude was worse on fractions under roots and read the cross as x.
    available = {
        "gemini": (settings.google_ai_api_key, llm._complete_vision_gemini),
        "claude": (settings.anthropic_api_key, llm._complete_vision_anthropic),
    }
    order = [name.strip().lower() for name in settings.ocr_engine_order.split(",")]
    order += [name for name in available if name not in order]
    engines = [available[name][1] for name in order if name in available and available[name][0]]
    if not engines:
        engines.append(llm._complete_vision_anthropic)
    answered = False
    for call in engines:
        try:
            raw = await call(image_b64, "image/png", READ_PROMPT)
        except Exception as exc:
            logger.warning("Pad calculator read failed on one engine: %s", exc)
            continue
        answered = True
        expr = _clean(raw)
        if expr:
            return expr, True
    return None, answered
