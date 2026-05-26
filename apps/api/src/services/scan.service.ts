/**
 * ScanService — bridges the Node.js API and the Python CV service.
 *
 * Responsibilities:
 *  1. Per-user rate limiting (Redis counter, sliding 60-second window)
 *  2. Forward image bytes to the CV service via HTTP
 *  3. Normalise the CV response into a unified ScanResult
 *  4. (Optionally) add a discrete log entry to the game state
 */
import type { PrismaClient } from '@prisma/client';
import type { Redis } from 'ioredis';
import {
  TooManyRequestsError,
  ServiceUnavailableError,
  ValidationError,
} from '../lib/errors.js';
import type {
  ScanResult,
  ScanCard,
  ScanCandidate,
  CvScanResponse,
} from '../schemas/scan.schema.js';

// ── Config (read once at import time) ────────────────────────────────────────

const CV_SERVICE_URL =
  process.env['CV_SERVICE_URL'] ?? 'http://localhost:8000';
const CV_SERVICE_SECRET =
  process.env['CV_SERVICE_SECRET'] ?? 'change-me-in-production';
const SCAN_RATE_LIMIT_MAX =
  parseInt(process.env['SCAN_RATE_LIMIT_MAX'] ?? '10', 10);
const SCAN_LOG_ENABLED =
  process.env['SCAN_LOG_ENABLED'] === 'true';
const SCAN_RATE_LIMIT_WINDOW_SECONDS = 60;

export class ScanService {
  constructor(
    private readonly redis: Redis,
    private readonly db: PrismaClient,
  ) {}

  // ── Public API ─────────────────────────────────────────────────────────────

  /**
   * Check rate limit, call CV service, return normalised result.
   *
   * @param userId    Authenticated user making the request
   * @param imageBuffer  Raw image bytes (JPEG/PNG)
   * @param roomId    Room the user is in (used for optional game-log entry)
   * @param userNickname  Display name for the log entry (if enabled)
   */
  async scan(
    userId: string,
    imageBuffer: Buffer,
    roomId?: string | undefined,
    userNickname?: string | undefined,
  ): Promise<ScanResult> {
    // 1. Rate limit (skip in test mode to keep tests fast)
    if (process.env['NODE_ENV'] !== 'test') {
      await this.enforceRateLimit(userId);
    }

    // 2. Call CV service
    const result = await this.callCvService(imageBuffer);

    // 3. Optional game-log entry
    if (SCAN_LOG_ENABLED && roomId && result.match) {
      await this.logConsult(roomId, userId, userNickname).catch(() => undefined);
    }

    return result;
  }

  /**
   * Convert a text-search result (list of cards from GET /api/cards/search)
   * into the unified ScanResult shape with method='text_search'.
   * Used by the fallback path.
   */
  static textSearchToScanResult(cards: DbCard[]): ScanResult {
    if (!cards.length) {
      return { match: null, confidence: 0, method: 'text_search', candidates: [] };
    }
    const [best, ...rest] = cards;
    return {
      match: dbCardToScanCard(best!),
      confidence: 1.0, // text match is exact
      method: 'text_search',
      candidates: rest.slice(0, 2).map((c) => ({
        card: dbCardToScanCard(c),
        confidence: 0.8,
      })),
    };
  }

  // ── Rate limiting ─────────────────────────────────────────────────────────

  private async enforceRateLimit(userId: string): Promise<void> {
    const key = `scan_limit:${userId}`;
    const count = await this.redis.incr(key);
    if (count === 1) {
      // First request in the window — set TTL
      await this.redis.expire(key, SCAN_RATE_LIMIT_WINDOW_SECONDS);
    }
    if (count > SCAN_RATE_LIMIT_MAX) {
      throw new TooManyRequestsError(
        `Scan rate limit exceeded (${SCAN_RATE_LIMIT_MAX} per minute)`,
      );
    }
  }

  // ── CV service HTTP call ──────────────────────────────────────────────────

  private async callCvService(imageBuffer: Buffer): Promise<ScanResult> {
    const base64 = imageBuffer.toString('base64');

    let response: Response;
    try {
      response = await fetch(`${CV_SERVICE_URL}/scan/base64`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Secret': CV_SERVICE_SECRET,
        },
        body: JSON.stringify({ image_base64: base64 }),
        signal: AbortSignal.timeout(15_000), // 15 s max
      });
    } catch (err) {
      // Network error — CV service unreachable
      throw new ServiceUnavailableError(
        'CV service is not reachable — use text search instead',
      );
    }

    if (!response.ok) {
      if (response.status === 422) {
        throw new ValidationError(
          'Image could not be processed — try a clearer crop',
        );
      }
      if (response.status === 503) {
        throw new ServiceUnavailableError(
          'CV service index not loaded — use text search instead',
        );
      }
      if (response.status === 401) {
        // Misconfigured internal secret — log but don't expose details
        console.error('[ScanService] CV service rejected internal secret');
        throw new ServiceUnavailableError('CV service authentication failed');
      }
      throw new ServiceUnavailableError(
        `CV service returned unexpected status ${response.status}`,
      );
    }

    const cvData = (await response.json()) as CvScanResponse;
    return this.normalizeCvResponse(cvData);
  }

  // ── Response normalisation ────────────────────────────────────────────────

  private async normalizeCvResponse(cv: CvScanResponse): Promise<ScanResult> {
    // Fetch the full card record so we include type + colors
    const card = await this.db.card.findUnique({
      where: { id: cv.card_id },
      select: {
        id: true,
        cardNumber: true,
        name: true,
        imageUrlLocal: true,
        type: true,
        color: true,
      },
    });

    const method = mapCvMethod(cv.method, cv.confidence);

    const match: ScanCard | null = card
      ? {
          id: card.id,
          cardNumber: card.cardNumber,
          name: card.name,
          imageUrl: card.imageUrlLocal ?? null,
          type: String(card.type),
          colors: card.color as string[],
        }
      : null;

    // Normalise candidates (only fetch from DB if present)
    let candidates: ScanCandidate[] = [];
    if (cv.candidates?.length) {
      const ids = cv.candidates.map((c) => c.card_id);
      const dbCards = await this.db.card.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          cardNumber: true,
          name: true,
          imageUrlLocal: true,
          type: true,
          color: true,
        },
      });
      const cardMap = new Map(dbCards.map((c) => [c.id, c]));
      for (const c of cv.candidates) {
        const dbCard = cardMap.get(c.card_id);
        if (!dbCard) continue;
        candidates.push({
          card: {
            id: dbCard.id,
            cardNumber: dbCard.cardNumber,
            name: dbCard.name,
            imageUrl: dbCard.imageUrlLocal ?? null,
            type: String(dbCard.type),
            colors: dbCard.color as string[],
          },
          confidence: c.confidence,
        });
      }
    }

    return { match, confidence: cv.confidence, method, candidates };
  }

  // ── Optional game log ─────────────────────────────────────────────────────

  private async logConsult(
    roomId: string,
    _userId: string,
    nickname?: string | undefined,
  ): Promise<void> {
    const { GameService } = await import('./game.service.js');
    const gs = new GameService(this.redis, this.db);
    const text = nickname
      ? `${nickname} consultou uma carta`
      : 'Um jogador consultou uma carta';

    await gs.applyAction(roomId, _userId, { type: 'add_log_entry', text }).catch(
      () => undefined, // best-effort — game may not be active
    );
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

type DbCard = {
  id: string;
  cardNumber: string;
  name: string;
  imageUrlLocal: string | null;
  type: string;
  color: unknown; // Prisma returns string[]
};

function dbCardToScanCard(c: DbCard): ScanCard {
  return {
    id: c.id,
    cardNumber: c.cardNumber,
    name: c.name,
    imageUrl: c.imageUrlLocal ?? null,
    type: c.type,
    colors: c.color as string[],
  };
}

function mapCvMethod(
  method: string,
  confidence: number,
): ScanResult['method'] {
  if (confidence < 0.7) return 'cv_low_confidence';
  switch (method) {
    case 'phash': return 'cv_phash';
    case 'ocr': return 'cv_ocr';
    case 'combined': return 'cv_combined';
    default: return 'cv_low_confidence';
  }
}
