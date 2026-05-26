"""
OpenCV image preprocessing for card recognition.

Pipeline:
  1. Decode raw bytes → BGR array
  2. (Optional) perspective correction via contour detection
  3. Resize to standard card dimensions
  4. CLAHE contrast normalisation (grayscale)

The output is always a grayscale numpy array of size TARGET_WxH, ready for
imagehash.phash() or OCR region extraction.
"""
from __future__ import annotations

import io
import logging

import cv2
import numpy as np
from PIL import Image

log = logging.getLogger(__name__)

# OPTCG cards are 63 × 88 mm — maintain ~1:1.4 aspect ratio for hashing
TARGET_W = 240
TARGET_H = 336


# ─── Public API ───────────────────────────────────────────────────────────────


def preprocess_for_phash(image_bytes: bytes) -> Image.Image:
    """
    Full preprocessing pipeline → returns a PIL Image ready for imagehash.phash().
    Raises ValueError if the image cannot be decoded.
    """
    corrected = _try_perspective_correction(image_bytes)
    img = _decode(corrected)
    img = cv2.resize(img, (TARGET_W, TARGET_H), interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    normalized = _apply_clahe(gray)
    return Image.fromarray(normalized)


def extract_name_region(image_bytes: bytes) -> Image.Image:
    """
    Crop and upscale the top portion of the card where the name text lives.
    Returns a high-contrast PIL Image ready for Tesseract.
    """
    img = _decode(image_bytes)
    h, w = img.shape[:2]

    # Name region: top 5–20% of card height, 5–95% of width
    y1, y2 = int(h * 0.05), int(h * 0.20)
    x1, x2 = int(w * 0.05), int(w * 0.95)
    region = img[y1:y2, x1:x2]

    # Upscale 3× — Tesseract performs better at higher resolution
    region = cv2.resize(region, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC)

    gray = cv2.cvtColor(region, cv2.COLOR_BGR2GRAY)
    _, thresh = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return Image.fromarray(thresh)


# ─── Internal helpers ─────────────────────────────────────────────────────────


def _decode(image_bytes: bytes) -> np.ndarray:
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Cannot decode image — unsupported format or corrupt data")
    return img


def _apply_clahe(gray: np.ndarray) -> np.ndarray:
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    return clahe.apply(gray)


def _try_perspective_correction(image_bytes: bytes) -> bytes:
    """
    Best-effort perspective correction.  Detects the largest quadrilateral
    contour (assumed to be the card) and warps it to TARGET_W × TARGET_H.
    Returns original bytes on any failure.
    """
    try:
        img = _decode(image_bytes)
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        edges = cv2.Canny(blurred, 50, 150)

        contours, _ = cv2.findContours(
            edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
        )
        if not contours:
            return image_bytes

        largest = max(contours, key=cv2.contourArea)
        img_area = img.shape[0] * img.shape[1]
        if cv2.contourArea(largest) < 0.30 * img_area:
            return image_bytes  # contour too small — probably noise

        peri = cv2.arcLength(largest, True)
        approx = cv2.approxPolyDP(largest, 0.02 * peri, True)
        if len(approx) != 4:
            return image_bytes  # not a quadrilateral

        pts = approx.reshape(4, 2).astype(np.float32)
        rect = _order_points(pts)

        dst = np.array(
            [
                [0, 0],
                [TARGET_W - 1, 0],
                [TARGET_W - 1, TARGET_H - 1],
                [0, TARGET_H - 1],
            ],
            dtype=np.float32,
        )
        M = cv2.getPerspectiveTransform(rect, dst)
        warped = cv2.warpPerspective(img, M, (TARGET_W, TARGET_H))

        success, buf = cv2.imencode(".jpg", warped, [cv2.IMWRITE_JPEG_QUALITY, 90])
        if not success:
            return image_bytes
        return buf.tobytes()

    except Exception as exc:
        log.debug("Perspective correction skipped: %s", exc)
        return image_bytes


def _order_points(pts: np.ndarray) -> np.ndarray:
    """
    Order 4 corner points as: top-left, top-right, bottom-right, bottom-left.
    """
    rect = np.zeros((4, 2), dtype=np.float32)
    s = pts.sum(axis=1)
    rect[0] = pts[np.argmin(s)]   # top-left  (smallest x+y)
    rect[2] = pts[np.argmax(s)]   # bottom-right (largest x+y)
    diff = np.diff(pts, axis=1).ravel()
    rect[1] = pts[np.argmin(diff)]  # top-right  (smallest y-x)
    rect[3] = pts[np.argmax(diff)]  # bottom-left (largest y-x)
    return rect
