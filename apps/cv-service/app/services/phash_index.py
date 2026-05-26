"""
In-memory perceptual hash index for card identification.

All card image hashes are loaded once from PostgreSQL at startup and kept in
memory as a list of (card_id, phash) tuples.  This avoids a DB round-trip on
every scan request and keeps latency in the single-digit millisecond range.

Typical size: ~4 000 OPTCG cards × ~8 bytes/hash ≈ 32 KB — negligible.
"""
from __future__ import annotations

import structlog
from dataclasses import dataclass
from threading import Lock
from typing import Optional

import imagehash
from sqlalchemy.orm import Session

log = structlog.get_logger(__name__)


@dataclass
class IndexEntry:
    card_id: str
    card_number: str
    name: str
    image_url: Optional[str]
    phash: imagehash.ImageHash


class PHashIndex:
    """
    Thread-safe in-memory index of card perceptual hashes.

    Usage:
        index = PHashIndex()
        index.load(db_session)
        matches = index.search(query_hash, top_k=3)
    """

    def __init__(self) -> None:
        self._entries: list[IndexEntry] = []
        self._lock = Lock()
        self._loaded = False

    # ── Build ────────────────────────────────────────────────────────────────

    def load(self, db: Session) -> int:
        """
        (Re)load all cards that have a pre-computed image_hash from the DB.
        Thread-safe — rebuilds a new list atomically then swaps.
        Returns the number of entries loaded.
        """
        from app.models.card import Card  # avoid circular import at module level

        rows = (
            db.query(
                Card.id,
                Card.card_number,
                Card.name,
                Card.image_url_local,
                Card.image_hash,
            )
            .filter(Card.image_hash.isnot(None))
            .all()
        )

        new_entries: list[IndexEntry] = []
        skipped = 0
        for row in rows:
            try:
                h = imagehash.hex_to_hash(row.image_hash)
                new_entries.append(
                    IndexEntry(
                        card_id=row.id,
                        card_number=row.card_number,
                        name=row.name,
                        image_url=row.image_url_local,
                        phash=h,
                    )
                )
            except Exception as exc:
                log.warning(
                    "Skipping card with bad hash",
                    card_id=row.id,
                    hash_value=row.image_hash,
                    error=str(exc),
                )
                skipped += 1

        with self._lock:
            self._entries = new_entries
            self._loaded = True

        log.info(
            "phash_index_loaded",
            loaded=len(new_entries),
            skipped=skipped,
        )
        return len(new_entries)

    # ── Query ────────────────────────────────────────────────────────────────

    def search(
        self,
        query_hash: imagehash.ImageHash,
        top_k: int = 3,
    ) -> list[tuple[IndexEntry, int]]:
        """
        Return the top_k closest cards sorted by ascending Hamming distance.
        Each result is (IndexEntry, hamming_distance).
        Returns an empty list if the index is empty.
        """
        with self._lock:
            entries = list(self._entries)  # snapshot under lock

        if not entries:
            return []

        results = [(entry, query_hash - entry.phash) for entry in entries]
        results.sort(key=lambda t: t[1])
        return results[:top_k]

    # ── Introspection ────────────────────────────────────────────────────────

    @property
    def size(self) -> int:
        with self._lock:
            return len(self._entries)

    @property
    def is_loaded(self) -> bool:
        return self._loaded


# ─── Singleton shared across the FastAPI app ──────────────────────────────────

_index = PHashIndex()


def get_index() -> PHashIndex:
    return _index
