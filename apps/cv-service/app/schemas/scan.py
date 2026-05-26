"""
Pydantic schemas for the /scan endpoints.
"""
from __future__ import annotations
from typing import Literal, Optional
from pydantic import BaseModel, Field


class CardCandidate(BaseModel):
    """A single candidate match returned when confidence is low."""
    card_id: str
    card_number: str
    name: str
    image_url: Optional[str] = None
    confidence: float = Field(ge=0.0, le=1.0)


class ScanResponse(BaseModel):
    """
    Successful scan result.

    method:
      - "phash"               — matched via perceptual hash (high confidence)
      - "phash_low_confidence"— pHash best guess, confidence below threshold
      - "ocr"                 — matched via OCR name extraction
      - "combined"            — pHash and OCR agreed on the same card
    """
    card_id: str
    card_number: str
    name: str
    image_url: Optional[str] = None
    confidence: float = Field(ge=0.0, le=1.0)
    method: Literal["phash", "phash_low_confidence", "ocr", "combined"]
    candidates: list[CardCandidate] = Field(
        default_factory=list,
        description="Top-3 candidates when confidence < threshold, for manual selection",
    )


class ScanErrorResponse(BaseModel):
    """Structured error for scan failures."""
    error: str
    detail: Optional[str] = None


class RebuildIndexResponse(BaseModel):
    """Response from /scan/rebuild-index."""
    cards_indexed: int
    status: Literal["ok", "error"]
    message: str = ""
