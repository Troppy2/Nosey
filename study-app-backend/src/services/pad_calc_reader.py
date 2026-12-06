"""Read one circled handwritten calculation into a pad_calc expression.

Only reading happens here; pad_calc.evaluate does the math. One vision call
per engine, Claude then Gemini (a failure moves on, never re-raised, per the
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
Keep any letters or variables exactly as written (x, y, n). Keep an = sign if one is written.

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
    engines = []
    if settings.anthropic_api_key:
        engines.append(llm._complete_vision_anthropic)
    if settings.google_ai_api_key:
        engines.append(llm._complete_vision_gemini)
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
