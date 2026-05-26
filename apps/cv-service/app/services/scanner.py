"""
Main scan pipeline: pHash primary, OCR secondary.

Strategy:
  1. Pre-process input image (perspective correction → resize → CLAHE)
  2. Compute pHash and search in-memory index
  3. If best match confidence ≥ threshold → return "phash" result
  4. Otherwise run OCR on the name region and search DB by name
  5. If OCR and pHash agree → return "combined" result (higher confidence)
  6. If only one found → return that with appropriate method
  7. If nothing found → return pHash best-guess with candidates

Confidence score:
  pHash: 1 – (hamming_distance / PHASH_BITS)
  OCR:   fixed at 0.60 (text quality is unpredictable)
  combined: max(phash_conf, 0.85) when both agree
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from typing import Optional

import imagehash
import pytesseract
from sqlalchemy.orm import Session

from app.config import settings
from app.services.phash_index import PHashIndex, IndexEntry
from app.services.preprocessor import preprocess_for_phash, extract_name_region

log = logging.getLogger(__name__)

PHASH_BITS = 64  # imagehash.phash() produces a 64-bit hash


# ─── Result types ─────────────────────────────────────────────────────────────


@dataclass
class CandidateMatch:
    card_id: str
    card_number: str
    name: str
    image_url: Optional[str]
    confidence: float


@dataclass
class ScanResult:
    card_id: str
    card_number: str
    name: str
    image_url: Optional[str]
    confidence: float
    method: str  # "phash" | "phash_low_confidence" | "ocr" | "combined"
    candidates: list[CandidateMatch] = field(default_factory=list)


# ─── Public API ───────────────────────────────────────────────────────────────


def scan_image(
    image_bytes: bytes,
    phash_index: PHashIndex,
    db: Session,
) -> ScanResult:
    """
    Run the full scan pipeline on the given image bytes.
    Raises ValueError if no match can be found at all.
    """
    # ── Step 1: pHash matching ────────────────────────────────────────────────
    pil_img = preprocess_for_phash(image_bytes)
    query_hash = imagehash.phash(pil_img)

    matches = phash_index.search(query_hash, top_k=3)
    candidates = _build_candidates(matches)

    phash_best: Optional[tuple[IndexEntry, float]] = None
    if matches:
        best_entry, best_dist = matches[0]
        best_conf = _hamming_to_conf(best_dist)
        phash_best = (best_entry, best_conf)

        if best_conf >= settings.scan_confidence_threshold:
            return ScanResult(
                card_id=best_entry.card_id,
                card_number=best_entry.card_number,
                name=best_entry.name,
                image_url=best_entry.image_url,
                confidence=best_conf,
                method="phash",
                candidates=candidates if best_conf < 0.90 else [],
            )

    # ── Step 2: OCR fallback ──────────────────────────────────────────────────
    ocr_card_id: Optional[str] = None
    ocr_entry: Optional[dict] = None
    try:
        ocr_entry = _run_ocr_match(image_bytes, db)
        if ocr_entry:
            ocr_card_id = ocr_entry["card_id"]
    except Exception as exc:
        log.warning("OCR pipeline failed", error=str(exc))

    # ── Step 3: Combine results ───────────────────────────────────────────────
    if phash_best and ocr_card_id:
        phash_entry, phash_conf = phash_best
        if phash_entry.card_id == ocr_card_id:
            # Both agree — high confidence "combined"
            return ScanResult(
                card_id=phash_entry.card_id,
                card_number=phash_entry.card_number,
                name=phash_entry.name,
                image_url=phash_entry.image_url,
                confidence=max(phash_conf, 0.85),
                method="combined",
            )

    # OCR alone gave a result
    if ocr_entry:
        return ScanResult(
            card_id=ocr_entry["card_id"],
            card_number=ocr_entry["card_number"],
            name=ocr_entry["name"],
            image_url=ocr_entry["image_url"],
            confidence=0.60,
            method="ocr",
            candidates=candidates,
        )

    # pHash low-confidence best-guess
    if phash_best:
        entry, conf = phash_best
        return ScanResult(
            card_id=entry.card_id,
            card_number=entry.card_number,
            name=entry.name,
            image_url=entry.image_url,
            confidence=conf,
            method="phash_low_confidence",
            candidates=candidates,
        )

    raise ValueError("Card not found — index may be empty or image quality too low")


# ─── Internal helpers ─────────────────────────────────────────────────────────


def _hamming_to_conf(distance: int) -> float:
    """Convert a Hamming distance (0–64) to a 0–1 confidence score."""
    return max(0.0, 1.0 - (distance / PHASH_BITS))


def _build_candidates(
    matches: list[tuple[IndexEntry, int]],
) -> list[CandidateMatch]:
    return [
        CandidateMatch(
            card_id=e.card_id,
            card_number=e.card_number,
            name=e.name,
            image_url=e.image_url,
            confidence=_hamming_to_conf(d),
        )
        for e, d in matches
    ]


def _run_ocr_match(image_bytes: bytes, db: Session) -> Optional[dict]:
    """
    Extract card name via OCR and look up the best DB match.
    Returns a dict with card fields, or None if OCR fails / yields no results.
    """
    from app.models.card import Card

    name_img = extract_name_region(image_bytes)

    # Tesseract with single-line PSM, LSTM engine
    raw_text: str = pytesseract.image_to_string(
        name_img, config="--psm 7 --oem 1"
    )

    # Strip non-alphanumeric except spaces, dots, hyphens
    cleaned = re.sub(r"[^a-zA-Z0-9\s.\-]", "", raw_text).strip()
    log.debug("OCR extracted text", raw=raw_text, cleaned=cleaned)

    if len(cleaned) < 3:
        return None

    # Use at most the first 25 chars for the search (avoid garbage)
    query = cleaned[:25]

    cards = (
        db.query(
            Card.id,
            Card.card_number,
            Card.name,
            Card.image_url_local,
        )
        .filter(Card.name.ilike(f"%{query}%"))
        .limit(3)
        .all()
    )

    if not cards:
        return None

    best = cards[0]
    return {
        "card_id": best.id,
        "card_number": best.card_number,
        "name": best.name,
        "image_url": best.image_url_local,
    }
