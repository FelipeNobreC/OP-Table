/**
 * Unified scan response contract.
 *
 * Both POST /api/rooms/:id/scan (CV-backed) and GET /api/cards/search (text
 * fallback) return the same `ScanResult` shape so the frontend can handle
 * both paths without branching.
 */
import { z } from 'zod';

// ─── Method codes ─────────────────────────────────────────────────────────────

export type ScanMethod =
  | 'cv_phash'           // CV matched via perceptual hash (high confidence)
  | 'cv_ocr'             // CV matched via OCR name extraction
  | 'cv_combined'        // pHash + OCR agreed on the same card
  | 'cv_low_confidence'  // CV returned a guess below the confidence threshold
  | 'text_search'        // fallback: user-supplied text search
  | 'cv_unavailable';    // CV service unreachable — caller should use text_search

// ─── Card snapshot (subset of full card, enough for the UI) ──────────────────

export interface ScanCard {
  id: string;
  cardNumber: string;
  name: string;
  imageUrl: string | null;
  type: string;
  colors: string[];
}

export interface ScanCandidate {
  card: ScanCard;
  confidence: number;
}

// ─── Unified result ───────────────────────────────────────────────────────────

export interface ScanResult {
  /** Best match — null only when nothing was found at all. */
  match: ScanCard | null;
  /** Confidence score 0–1 (1.0 = certain). */
  confidence: number;
  method: ScanMethod;
  /** Top-3 alternatives when confidence < threshold; empty otherwise. */
  candidates: ScanCandidate[];
}

// ─── CV service response shape (internal, not exported to clients) ────────────

export interface CvScanResponse {
  card_id: string;
  card_number: string;
  name: string;
  image_url: string | null;
  confidence: number;
  method: string;
  candidates: Array<{
    card_id: string;
    card_number: string;
    name: string;
    image_url: string | null;
    confidence: number;
  }>;
}

// ─── Route param / query schemas ──────────────────────────────────────────────

export const roomScanParamsSchema = z.object({
  id: z.string().uuid(),
});

export const scanLogOptionsSchema = z.object({
  /**
   * Whether to add a discrete "consulted a card" entry to the game log.
   * Controlled by SCAN_LOG_ENABLED env var.  Defaults to false.
   */
  logConsult: z.boolean().default(false),
});
