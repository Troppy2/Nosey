"""Read a scratch pad drawing for in-test Kojo, on the free OCR engine only."""
from __future__ import annotations

import asyncio

from src.services.ocr_service import OcrService
from src.utils.logger import get_logger

logger = get_logger(__name__)

_TIMEOUT_SECONDS = 20


async def read_pad_work(image_b64: str) -> str:
    """The student's working as text, or "" when it could not be read.

    Never raises: an unreadable page must not stop Kojo from answering.
    """
    try:
        result = await asyncio.wait_for(
            OcrService().transcribe(image_b64, free_only=True), timeout=_TIMEOUT_SECONDS
        )
    except Exception as exc:
        logger.warning("Kojo could not read the scratch pad: %s", exc)
        return ""
    return result.transcript if result else ""
