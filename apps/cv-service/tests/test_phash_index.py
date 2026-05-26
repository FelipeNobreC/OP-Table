"""
Tests for the in-memory pHash index.
"""
from __future__ import annotations

import imagehash
import pytest
from unittest.mock import MagicMock, patch

from app.services.phash_index import PHashIndex, IndexEntry
from tests.conftest import (
    CARD_A_ID,
    CARD_B_ID,
    CARD_A_BYTES,
    CARD_B_BYTES,
    make_phash_for_bytes,
    make_noisy_card,
    make_halved_card,
)


class TestPHashIndex:
    def test_empty_index_is_not_loaded(self):
        idx = PHashIndex()
        assert not idx.is_loaded
        assert idx.size == 0

    def test_search_on_empty_index_returns_empty(self):
        idx = PHashIndex()
        query = make_phash_for_bytes(CARD_A_BYTES)
        assert idx.search(query) == []

    def test_search_finds_exact_match(self, populated_index):
        query = make_phash_for_bytes(CARD_A_BYTES)
        results = populated_index.search(query, top_k=1)
        assert len(results) == 1
        entry, distance = results[0]
        assert entry.card_id == CARD_A_ID
        assert distance == 0  # exact match

    def test_search_returns_closest_match(self, populated_index):
        """
        A JPEG re-save of Card A (minor quality loss) should still match Card A,
        not Card B which has a fundamentally different stripe orientation.
        """
        import io
        from PIL import Image
        # Re-encode at slightly lower quality to simulate minor degradation
        pil_img = Image.open(io.BytesIO(CARD_A_BYTES))
        buf = io.BytesIO()
        pil_img.save(buf, format="JPEG", quality=70)
        degraded_a = buf.getvalue()

        query = make_phash_for_bytes(degraded_a)
        results = populated_index.search(query, top_k=2)
        assert len(results) == 2
        best_entry, _ = results[0]
        assert best_entry.card_id == CARD_A_ID

    def test_search_top_k_limits_results(self, populated_index):
        query = make_phash_for_bytes(CARD_A_BYTES)
        results = populated_index.search(query, top_k=1)
        assert len(results) == 1

    def test_search_results_sorted_by_distance(self, populated_index):
        query = make_phash_for_bytes(CARD_A_BYTES)
        results = populated_index.search(query, top_k=2)
        distances = [d for _, d in results]
        assert distances == sorted(distances)

    def test_reload_replaces_entries(self, populated_index):
        initial_size = populated_index.size
        # Add an extra entry directly
        populated_index._entries.append(
            IndexEntry(
                card_id="extra-id",
                card_number="OP99-099",
                name="Extra Card",
                image_url=None,
                phash=make_phash_for_bytes(CARD_A_BYTES),
            )
        )
        assert populated_index.size == initial_size + 1

        # Simulating a reload with a mock DB that returns only 1 card
        mock_row = MagicMock()
        mock_row.id = CARD_A_ID
        mock_row.card_number = "OP01-001"
        mock_row.name = "Card Alpha"
        mock_row.image_url_local = None
        mock_row.image_hash = str(make_phash_for_bytes(CARD_A_BYTES))

        mock_db = MagicMock()
        mock_db.query.return_value.filter.return_value.all.return_value = [mock_row]

        count = populated_index.load(mock_db)
        assert count == 1
        assert populated_index.size == 1

    def test_load_skips_cards_with_bad_hash(self):
        idx = PHashIndex()

        good_row = MagicMock()
        good_row.id = CARD_A_ID
        good_row.card_number = "OP01-001"
        good_row.name = "Good"
        good_row.image_url_local = None
        good_row.image_hash = str(make_phash_for_bytes(CARD_A_BYTES))

        bad_row = MagicMock()
        bad_row.id = "bad-id"
        bad_row.card_number = "OP99-999"
        bad_row.name = "Bad"
        bad_row.image_url_local = None
        bad_row.image_hash = "not-a-valid-hex-hash"

        mock_db = MagicMock()
        mock_db.query.return_value.filter.return_value.all.return_value = [
            good_row,
            bad_row,
        ]

        count = idx.load(mock_db)
        # Only the good row should be loaded
        assert count == 1
        assert idx.size == 1

    def test_index_is_loaded_after_load(self, populated_index):
        assert populated_index.is_loaded
