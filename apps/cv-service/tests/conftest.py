"""
Shared fixtures for CV service tests.

Synthetic card images are generated with PIL — no real card images required.
"""
from __future__ import annotations

import io
import random

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from app.main import app
from app.services.phash_index import PHashIndex, IndexEntry, get_index
import imagehash


# ─── Image helpers ────────────────────────────────────────────────────────────


def make_solid_card(color: tuple[int, int, int] = (200, 100, 50)) -> bytes:
    """Solid-color card — useful for basic pipeline smoke tests."""
    img = Image.new("RGB", (240, 336), color=color)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return buf.getvalue()


def make_halved_card(top_dark: bool = True) -> bytes:
    """
    Card where one half is black and the other is white.

    top_dark=True  → top half black, bottom half white  (Card A)
    top_dark=False → left half black, right half white  (Card B)

    These produce clearly different pHashes (distance ≈ 8 bits) even after
    CLAHE normalization, unlike fine stripes which alias to the same DCT
    coefficients at the 32×32 scale used by imagehash.phash().
    """
    img = Image.new("RGB", (240, 336), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    if top_dark:
        draw.rectangle([(0, 0), (239, 167)], fill=(0, 0, 0))   # top half
    else:
        draw.rectangle([(0, 0), (119, 335)], fill=(0, 0, 0))   # left half
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)
    return buf.getvalue()


def make_noisy_card(
    base_color: tuple[int, int, int] = (200, 100, 50),
    noise: int = 10,
) -> bytes:
    """Card with slight colour noise — simulates illumination variance."""
    r, g, b = base_color
    img = Image.new("RGB", (240, 336))
    pixels = img.load()
    rng = random.Random(42)
    for x in range(240):
        for y in range(336):
            pixels[x, y] = (
                max(0, min(255, r + rng.randint(-noise, noise))),
                max(0, min(255, g + rng.randint(-noise, noise))),
                max(0, min(255, b + rng.randint(-noise, noise))),
            )
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()


def make_phash_for_bytes(image_bytes: bytes) -> imagehash.ImageHash:
    """
    Compute pHash using the SAME pipeline as the scanner (preprocess_for_phash),
    so test index hashes match real query hashes exactly.
    """
    from app.services.preprocessor import preprocess_for_phash
    pil_img = preprocess_for_phash(image_bytes)
    return imagehash.phash(pil_img)


# ─── Mock pHash index ─────────────────────────────────────────────────────────

CARD_A_ID = "aaaaaaaa-0000-0000-0000-000000000001"
CARD_B_ID = "bbbbbbbb-0000-0000-0000-000000000002"

# Halved images: top-dark vs left-dark — distinct pHashes (distance ≈ 8 bits)
CARD_A_BYTES = make_halved_card(top_dark=True)
CARD_B_BYTES = make_halved_card(top_dark=False)


@pytest.fixture()
def populated_index() -> PHashIndex:
    """
    A PHashIndex pre-loaded with two synthetic cards (A and B).
    """
    index = PHashIndex()
    index._entries = [
        IndexEntry(
            card_id=CARD_A_ID,
            card_number="OP01-001",
            name="Card Alpha",
            image_url="https://example.com/OP01-001.jpg",
            phash=make_phash_for_bytes(CARD_A_BYTES),
        ),
        IndexEntry(
            card_id=CARD_B_ID,
            card_number="OP01-002",
            name="Card Beta",
            image_url="https://example.com/OP01-002.jpg",
            phash=make_phash_for_bytes(CARD_B_BYTES),
        ),
    ]
    index._loaded = True
    return index


# ─── Test client ─────────────────────────────────────────────────────────────


@pytest.fixture()
def client(populated_index, monkeypatch) -> TestClient:
    """
    FastAPI TestClient with the singleton pHash index replaced by our mock.
    The internal secret is set to the test value.
    """
    # Replace singleton
    from app.routes import scan as scan_module
    from app.services import phash_index as phash_module

    monkeypatch.setattr(phash_module, "_index", populated_index)

    return TestClient(app)


INTERNAL_SECRET = "change-me-in-production"
SECRET_HEADER = {"X-Internal-Secret": INTERNAL_SECRET}
