#!/usr/bin/env python3
"""
Compute and store perceptual hashes for all card images.

For each card whose image_url_local is set and image_hash is NULL (or all cards
when --rebuild-all is passed), this script:
  1. Loads the image (local file path or HTTP URL)
  2. Computes imagehash.phash()
  3. Writes the hex string back to the `image_hash` column

Run this once after the initial card sync (Step 3), and again whenever new
cards are added.  After this script finishes, call:

    POST /scan/rebuild-index

to reload the in-memory index in the running CV service.

Usage:
    # From the cv-service root:
    python scripts/build_phash_index.py
    python scripts/build_phash_index.py --rebuild-all
    python scripts/build_phash_index.py --batch-size 25 --dry-run
"""
from __future__ import annotations

import argparse
import io
import os
import sys
from pathlib import Path

# Allow importing app modules when run from the scripts directory
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

# Load .env before importing app modules that read settings
from dotenv import load_dotenv
load_dotenv(ROOT / ".env")

import httpx
import imagehash
from PIL import Image
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.card import Card
from app.services.preprocessor import preprocess_for_phash


# ─── Image loading ────────────────────────────────────────────────────────────


def load_image_bytes(url_or_path: str, client: httpx.Client) -> bytes:
    """
    Load image bytes from a URL or a local file path.
    """
    if url_or_path.startswith(("http://", "https://")):
        resp = client.get(url_or_path, follow_redirects=True, timeout=30)
        resp.raise_for_status()
        return resp.content
    else:
        return Path(url_or_path).read_bytes()


def compute_phash(image_bytes: bytes) -> str:
    """
    Compute pHash using the SAME preprocessing pipeline as the scanner
    (perspective correction → resize → CLAHE → imagehash.phash).

    This ensures index hashes match query hashes at scan time.
    Returns a hex string (16 hex chars = 64 bits).
    """
    pil_img = preprocess_for_phash(image_bytes)
    h = imagehash.phash(pil_img)
    return str(h)  # e.g., "d8e2b4c0a1f34e8f"


# ─── Main ─────────────────────────────────────────────────────────────────────


def build_index(*, rebuild_all: bool, batch_size: int, dry_run: bool) -> None:
    db: Session = SessionLocal()

    try:
        query = db.query(Card).filter(Card.image_url_local.isnot(None))
        if not rebuild_all:
            query = query.filter(Card.image_hash.is_(None))

        cards = query.order_by(Card.card_number).all()
        total = len(cards)

        if total == 0:
            print("✓ All cards already have hashes — nothing to do.")
            print("  Use --rebuild-all to force recomputation.")
            return

        mode = "REBUILD ALL" if rebuild_all else "FILL MISSING"
        print(f"[{mode}] Processing {total} cards (batch_size={batch_size})")
        if dry_run:
            print("  DRY RUN — no writes will be made")

        ok = failed = 0

        with httpx.Client(timeout=30) as client:
            for i, card in enumerate(cards, start=1):
                try:
                    image_bytes = load_image_bytes(card.image_url_local, client)
                    h = compute_phash(image_bytes)

                    if not dry_run:
                        card.image_hash = h
                        db.add(card)

                    ok += 1

                except Exception as exc:
                    print(f"  ✗ FAILED {card.card_number} ({card.id[:8]}): {exc}")
                    failed += 1

                # Commit in batches to avoid holding large transactions
                if not dry_run and i % batch_size == 0:
                    db.commit()
                    print(f"  → {i}/{total} committed …")

        if not dry_run:
            db.commit()

        print(f"\nDone: {ok} ok, {failed} failed out of {total} total")
        if not dry_run:
            print(
                "\nNow reload the in-memory index:\n"
                "  curl -X POST http://localhost:8000/scan/rebuild-index \\\n"
                '       -H "X-Internal-Secret: <your-secret>"'
            )

    finally:
        db.close()


# ─── CLI ──────────────────────────────────────────────────────────────────────


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build perceptual hash index for OPTCG card images"
    )
    parser.add_argument(
        "--rebuild-all",
        action="store_true",
        help="Recompute hashes for ALL cards, not just those missing image_hash",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=50,
        metavar="N",
        help="Commit every N cards (default: 50)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Compute hashes but do not write to the database",
    )
    args = parser.parse_args()

    build_index(
        rebuild_all=args.rebuild_all,
        batch_size=args.batch_size,
        dry_run=args.dry_run,
    )


if __name__ == "__main__":
    main()
