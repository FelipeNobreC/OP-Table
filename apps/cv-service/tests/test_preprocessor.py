"""
Tests for the OpenCV preprocessing pipeline.

All tests use synthetic PIL images — no real card assets required.
"""
from __future__ import annotations

import io
import pytest
from PIL import Image
import numpy as np

from app.services.preprocessor import (
    preprocess_for_phash,
    extract_name_region,
    TARGET_H,
    TARGET_W,
)
from tests.conftest import make_solid_card, make_noisy_card, make_halved_card


def make_rgb_bytes(width: int = 300, height: int = 400) -> bytes:
    img = Image.new("RGB", (width, height), color=(120, 80, 200))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()


class TestPreprocessForPhash:
    def test_returns_pil_image(self):
        result = preprocess_for_phash(make_rgb_bytes())
        assert isinstance(result, Image.Image)

    def test_output_is_correct_size(self):
        result = preprocess_for_phash(make_rgb_bytes(300, 400))
        assert result.size == (TARGET_W, TARGET_H)

    def test_output_is_grayscale(self):
        result = preprocess_for_phash(make_rgb_bytes())
        assert result.mode == "L"

    def test_solid_color_card(self):
        image_bytes = make_solid_card((200, 100, 50))
        result = preprocess_for_phash(image_bytes)
        assert result.size == (TARGET_W, TARGET_H)

    def test_noisy_card(self):
        image_bytes = make_noisy_card((200, 100, 50), noise=20)
        result = preprocess_for_phash(image_bytes)
        assert result.size == (TARGET_W, TARGET_H)

    def test_raises_on_corrupt_data(self):
        with pytest.raises(ValueError, match="Cannot decode"):
            preprocess_for_phash(b"not an image")

    def test_raises_on_empty_bytes(self):
        with pytest.raises((ValueError, Exception)):
            preprocess_for_phash(b"")

    def test_different_inputs_produce_different_output(self):
        """
        Halved images (top-dark vs left-dark) produce different pHashes even after
        CLAHE normalization. Fine-stripe patterns alias to the same DCT coefficients
        at the 32×32 pHash scale, so we use half-image patterns instead.
        """
        import imagehash
        out_a = preprocess_for_phash(make_halved_card(top_dark=True))
        out_b = preprocess_for_phash(make_halved_card(top_dark=False))
        h_a = imagehash.phash(out_a)
        h_b = imagehash.phash(out_b)
        assert (h_a - h_b) > 2


class TestExtractNameRegion:
    def test_returns_pil_image(self):
        image_bytes = make_solid_card()
        result = extract_name_region(image_bytes)
        assert isinstance(result, Image.Image)

    def test_output_is_grayscale(self):
        result = extract_name_region(make_solid_card())
        assert result.mode == "L"

    def test_region_is_narrower_than_full_card(self):
        """Name region is only the top ~15% → height should be much smaller."""
        result = extract_name_region(make_solid_card())
        # After 3× upscale: original h ≈ TARGET_H * 0.15, × 3 = TARGET_H * 0.45
        assert result.height < TARGET_H
