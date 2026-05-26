"""
Scan endpoints — card identification from a camera crop.

Authentication: internal secret via X-Internal-Secret header.
This service is not exposed to the internet; only the Node.js API calls it.

POST /scan
  Accepts:
    - multipart/form-data  field name "file"
    - application/json     body { "image_base64": "<base64>" }
  Returns: ScanResponse (or 422 on bad image / 503 if index not loaded)

POST /scan/rebuild-index
  Rebuilds the in-memory pHash index from the current DB state.
  Call this after running scripts/build_phash_index.py.

GET /scan/status
  Index size + loaded flag — useful for health dashboards.
"""
from __future__ import annotations

import base64
import logging
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, File, Header, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.schemas.scan import RebuildIndexResponse, ScanResponse
from app.services.phash_index import PHashIndex, get_index
from app.services.scanner import scan_image

log = logging.getLogger(__name__)
router = APIRouter(prefix="/scan", tags=["scan"])

_MAX_BYTES = int(settings.scan_max_image_size_mb * 1024 * 1024)


# ─── Auth dependency ──────────────────────────────────────────────────────────


def verify_internal_secret(
    x_internal_secret: Annotated[Optional[str], Header()] = None,
) -> None:
    """Reject requests that don't carry the correct internal secret."""
    if x_internal_secret != settings.api_internal_secret:
        raise HTTPException(status_code=401, detail="Invalid internal secret")


# ─── Request body for base64 upload ──────────────────────────────────────────


class Base64ScanBody(BaseModel):
    image_base64: str


# ─── Endpoints ────────────────────────────────────────────────────────────────


@router.post(
    "",
    response_model=ScanResponse,
    summary="Identify a card from a camera crop (multipart)",
    dependencies=[Depends(verify_internal_secret)],
)
async def scan_multipart(
    file: Annotated[UploadFile, File(description="Card crop image (JPEG/PNG)")],
    db: Session = Depends(get_db),
    index: PHashIndex = Depends(get_index),
) -> ScanResponse:
    """
    Identify a card from an uploaded image file.

    Pre-processes with OpenCV (perspective correction + CLAHE), computes pHash,
    and searches the in-memory index.  Falls back to OCR if confidence is low.
    """
    if not index.is_loaded:
        raise HTTPException(
            status_code=503,
            detail="pHash index not loaded — call POST /scan/rebuild-index first",
        )

    image_bytes = await file.read()
    if len(image_bytes) > _MAX_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Image too large (max {settings.scan_max_image_size_mb} MB)",
        )
    if len(image_bytes) == 0:
        raise HTTPException(status_code=422, detail="Empty image")

    return _run_scan(image_bytes, index, db)


@router.post(
    "/base64",
    response_model=ScanResponse,
    summary="Identify a card from a base64-encoded image",
    dependencies=[Depends(verify_internal_secret)],
)
def scan_base64(
    body: Base64ScanBody,
    db: Session = Depends(get_db),
    index: PHashIndex = Depends(get_index),
) -> ScanResponse:
    """
    Identify a card from a base64-encoded image string.
    Useful when the caller cannot send multipart (e.g., JSON-only clients).
    """
    if not index.is_loaded:
        raise HTTPException(
            status_code=503,
            detail="pHash index not loaded",
        )

    try:
        image_bytes = base64.b64decode(body.image_base64)
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid base64 encoding")

    if len(image_bytes) > _MAX_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Image too large (max {settings.scan_max_image_size_mb} MB)",
        )

    return _run_scan(image_bytes, index, db)


@router.post(
    "/rebuild-index",
    response_model=RebuildIndexResponse,
    summary="Reload the pHash index from the database",
    dependencies=[Depends(verify_internal_secret)],
)
def rebuild_index(
    db: Session = Depends(get_db),
    index: PHashIndex = Depends(get_index),
) -> RebuildIndexResponse:
    """
    Reload all pre-computed image hashes from PostgreSQL into memory.
    Call this after running `python scripts/build_phash_index.py`.
    """
    try:
        count = index.load(db)
        return RebuildIndexResponse(
            cards_indexed=count,
            status="ok",
            message=f"Index rebuilt with {count} cards",
        )
    except Exception as exc:
        log.exception("rebuild_index_failed")
        return RebuildIndexResponse(
            cards_indexed=0,
            status="error",
            message=str(exc),
        )


class IndexStatusResponse(BaseModel):
    loaded: bool
    cards_indexed: int


@router.get(
    "/status",
    response_model=IndexStatusResponse,
    summary="pHash index status",
)
def index_status(
    index: PHashIndex = Depends(get_index),
) -> IndexStatusResponse:
    """Returns whether the index is loaded and how many cards it contains."""
    return IndexStatusResponse(
        loaded=index.is_loaded,
        cards_indexed=index.size,
    )


# ─── Shared scan logic ────────────────────────────────────────────────────────


def _run_scan(
    image_bytes: bytes,
    index: PHashIndex,
    db: Session,
) -> ScanResponse:
    try:
        result = scan_image(image_bytes, index, db)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception:
        log.exception("scan_pipeline_error")
        raise HTTPException(status_code=500, detail="Internal scan error")

    return ScanResponse(
        card_id=result.card_id,
        card_number=result.card_number,
        name=result.name,
        image_url=result.image_url,
        confidence=result.confidence,
        method=result.method,  # type: ignore[arg-type]
        candidates=[
            {
                "card_id": c.card_id,
                "card_number": c.card_number,
                "name": c.name,
                "image_url": c.image_url,
                "confidence": c.confidence,
            }
            for c in result.candidates
        ],
    )
