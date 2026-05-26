"""
Integration tests for the /scan API endpoints.

Uses FastAPI TestClient with a pre-populated mock pHash index.
No real card images or database needed.
"""
from __future__ import annotations

import base64
import io
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from unittest.mock import MagicMock, patch

from tests.conftest import (
    CARD_A_ID,
    CARD_A_BYTES,
    CARD_B_BYTES,
    SECRET_HEADER,
    make_solid_card,
)


# ─── /scan status ─────────────────────────────────────────────────────────────


class TestScanStatus:
    def test_status_returns_loaded_true(self, client: TestClient):
        resp = client.get("/scan/status")
        assert resp.status_code == 200
        data = resp.json()
        assert data["loaded"] is True
        assert data["cards_indexed"] == 2

    def test_status_no_auth_required(self, client: TestClient):
        """Status endpoint is public — no internal secret needed."""
        resp = client.get("/scan/status")
        assert resp.status_code == 200


# ─── /scan (multipart) ────────────────────────────────────────────────────────


class TestScanMultipart:
    def _post_image(self, client: TestClient, image_bytes: bytes) -> dict:
        return client.post(
            "/scan",
            files={"file": ("card.jpg", image_bytes, "image/jpeg")},
            headers=SECRET_HEADER,
        )

    def test_returns_200_with_match(self, client: TestClient):
        resp = self._post_image(client, CARD_A_BYTES)
        assert resp.status_code == 200

    def test_returns_card_id(self, client: TestClient):
        resp = self._post_image(client, CARD_A_BYTES)
        data = resp.json()
        assert data["card_id"] == CARD_A_ID

    def test_returns_card_number(self, client: TestClient):
        resp = self._post_image(client, CARD_A_BYTES)
        data = resp.json()
        assert data["card_number"] == "OP01-001"

    def test_returns_confidence_between_0_and_1(self, client: TestClient):
        resp = self._post_image(client, CARD_A_BYTES)
        data = resp.json()
        assert 0.0 <= data["confidence"] <= 1.0

    def test_returns_method_field(self, client: TestClient):
        resp = self._post_image(client, CARD_A_BYTES)
        data = resp.json()
        assert data["method"] in {"phash", "phash_low_confidence", "ocr", "combined"}

    def test_exact_match_has_high_confidence(self, client: TestClient):
        """Feeding back the same image should yield confidence close to 1.0."""
        resp = self._post_image(client, CARD_A_BYTES)
        data = resp.json()
        assert data["confidence"] > 0.85

    def test_different_card_identified_correctly(self, client: TestClient):
        resp = self._post_image(client, CARD_B_BYTES)
        data = resp.json()
        assert data["card_id"] == "bbbbbbbb-0000-0000-0000-000000000002"

    def test_returns_401_without_secret(self, client: TestClient):
        resp = client.post(
            "/scan",
            files={"file": ("card.jpg", CARD_A_BYTES, "image/jpeg")},
        )
        assert resp.status_code == 401

    def test_returns_422_for_corrupt_image(self, client: TestClient):
        resp = client.post(
            "/scan",
            files={"file": ("card.jpg", b"not-an-image", "image/jpeg")},
            headers=SECRET_HEADER,
        )
        assert resp.status_code == 422

    def test_returns_422_for_empty_image(self, client: TestClient):
        resp = client.post(
            "/scan",
            files={"file": ("card.jpg", b"", "image/jpeg")},
            headers=SECRET_HEADER,
        )
        assert resp.status_code == 422

    def test_returns_503_when_index_not_loaded(self, monkeypatch):
        """If the index is empty/not loaded, the endpoint returns 503."""
        from app.services import phash_index as phash_module
        from app.main import app as fastapi_app

        empty_index = phash_module.PHashIndex()  # fresh, not loaded
        monkeypatch.setattr(phash_module, "_index", empty_index)

        c = TestClient(fastapi_app)
        resp = c.post(
            "/scan",
            files={"file": ("card.jpg", CARD_A_BYTES, "image/jpeg")},
            headers=SECRET_HEADER,
        )
        assert resp.status_code == 503


# ─── /scan/base64 ─────────────────────────────────────────────────────────────


class TestScanBase64:
    def test_returns_200_with_valid_base64(self, client: TestClient):
        b64 = base64.b64encode(CARD_A_BYTES).decode()
        resp = client.post(
            "/scan/base64",
            json={"image_base64": b64},
            headers=SECRET_HEADER,
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["card_id"] == CARD_A_ID

    def test_returns_422_for_invalid_base64(self, client: TestClient):
        resp = client.post(
            "/scan/base64",
            json={"image_base64": "!!!not-base64!!!"},
            headers=SECRET_HEADER,
        )
        assert resp.status_code == 422

    def test_returns_401_without_secret(self, client: TestClient):
        b64 = base64.b64encode(CARD_A_BYTES).decode()
        resp = client.post("/scan/base64", json={"image_base64": b64})
        assert resp.status_code == 401


# ─── /scan/rebuild-index ──────────────────────────────────────────────────────


class TestRebuildIndex:
    def test_rebuild_returns_200(self, client: TestClient, monkeypatch):
        """
        Mock the DB query so we don't need a real Postgres instance.
        """
        from app.services import phash_index as phash_module
        import imagehash

        # Use the already-populated index but mock the load() to count 3
        populated = phash_module._index

        mock_db = MagicMock()

        # build fake DB rows
        def fake_load(db):
            # just return the existing size — don't actually reload
            return populated.size

        monkeypatch.setattr(populated, "load", fake_load)

        resp = client.post("/scan/rebuild-index", headers=SECRET_HEADER)
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"
        assert data["cards_indexed"] == populated.size

    def test_rebuild_returns_401_without_secret(self, client: TestClient):
        resp = client.post("/scan/rebuild-index")
        assert resp.status_code == 401


# ─── Health ───────────────────────────────────────────────────────────────────


class TestHealth:
    def test_health_endpoint(self, client: TestClient):
        """
        Health endpoint always returns 200 — status may be 'healthy' or 'degraded'
        depending on whether Postgres/Redis are reachable in the test environment.
        """
        resp = client.get("/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data.get("status") in {"healthy", "degraded"}
        assert "timestamp" in data
        assert "checks" in data
