"""Request/response for the scratch pad calculator (spec-pad-calculator.md)."""
from typing import Optional

from pydantic import BaseModel, Field

# A cropped selection rendered at 2x is well under this; base64 adds a third.
MAX_IMAGE_B64_CHARS = 2_000_000


class PadCalcRequest(BaseModel):
    # Exactly one: an image of the circled ink (Kojo reads it), or a typed
    # expression (the Edit path, no LLM call).
    image_b64: Optional[str] = Field(default=None, max_length=MAX_IMAGE_B64_CHARS)
    expression: Optional[str] = Field(default=None, max_length=200)


class PadCalcResponse(BaseModel):
    ok: bool
    expression: Optional[str] = None  # what Kojo read (or the typed one), normalized
    value: Optional[str] = None
    exact: Optional[str] = None
    error: Optional[str] = None  # plain-language reason when ok is false
    error_kind: Optional[str] = None  # unreadable | variable | syntax | math | too_big
