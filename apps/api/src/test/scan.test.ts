/**
 * Step 9 — Scan endpoint integration tests
 *
 * Strategy: mock the CV service HTTP call (fetch) so tests don't require
 * a running Python service.  We test:
 *  1. Successful identification (high confidence)
 *  2. Low-confidence response (candidates returned)
 *  3. CV service unavailable → 503
 *  4. Image validation errors → 422
 *  5. Auth / participation checks → 401 / 403
 *  6. Rate limit enforcement → 429 (only when NODE_ENV ≠ test, so bypassed here)
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  buildTestApp,
  makeTestToken,
  authHeader,
  getTestPrisma,
  getTestRedis,
  cleanDb,
  cleanCards,
  cleanRooms,
  cleanGameState,
} from './helpers.js';
import type { PrismaClient } from '@prisma/client';
import type { Redis } from 'ioredis';

// ─── Test actors ──────────────────────────────────────────────────────────────

const USER_A = '20000000-0000-0000-0000-000000000001';
const USER_B = '20000000-0000-0000-0000-000000000002';
const tokenA = makeTestToken({ sub: USER_A, email: 'a@test.com', role: 'authenticated' });
const tokenB = makeTestToken({ sub: USER_B, email: 'b@test.com', role: 'authenticated' });

// A minimal valid 1×1 JPEG (bytes)
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDB' +
  'kSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBD' +
  'AQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMj' +
  'IyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/' +
  'EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEB' +
  'AAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AJQAB/9k=',
  'base64',
);

// ─── CV mock response builders ────────────────────────────────────────────────

function mockCvHighConfidence(cardId: string) {
  return {
    card_id: cardId,
    card_number: 'OP01-001',
    name: 'Monkey D. Luffy',
    image_url: 'https://example.com/OP01-001.jpg',
    confidence: 0.95,
    method: 'phash',
    candidates: [],
  };
}

function mockCvLowConfidence(cardId: string, altId: string) {
  return {
    card_id: cardId,
    card_number: 'OP01-001',
    name: 'Monkey D. Luffy',
    image_url: 'https://example.com/OP01-001.jpg',
    confidence: 0.45,
    method: 'phash_low_confidence',
    candidates: [
      { card_id: cardId, card_number: 'OP01-001', name: 'Monkey D. Luffy', image_url: null, confidence: 0.45 },
      { card_id: altId, card_number: 'OP01-002', name: 'Roronoa Zoro', image_url: null, confidence: 0.30 },
    ],
  };
}

// ─── Test suite ───────────────────────────────────────────────────────────────

describe('POST /api/rooms/:id/scan', () => {
  let app: FastifyInstance;
  let db: PrismaClient;
  let redis: Redis;
  let roomId: string;
  let cardId: string;
  let altCardId: string;

  beforeAll(async () => {
    app = await buildTestApp();
    db = getTestPrisma();
    redis = getTestRedis();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await app.close();
    await db.$disconnect();
    await redis.quit();
  });

  beforeEach(async () => {
    await cleanDb(db);
    await cleanCards(db);
    await cleanRooms(redis);
    await cleanGameState(redis);

    // ── Seed users & cards ─────────────────────────────────────────────────
    await db.user.createMany({
      data: [
        { id: USER_A, nickname: 'PlayerA' },
        { id: USER_B, nickname: 'PlayerB' },
      ],
    });

    // Seed a card set + two cards
    await db.cardSet.create({
      data: { code: 'OP01', name: 'Romance Dawn' },
    });

    const leaderCard = await db.card.create({
      data: {
        externalId: 'ext-scan-leader',
        name: 'Monkey D. Luffy',
        setCode: 'OP01',
        cardNumber: 'OP01-001',
        color: ['RED'],
        type: 'LEADER',
        rarity: 'LEADER',
        rawJson: {},
        syncedAt: new Date(),
      },
    });
    cardId = leaderCard.id;

    const altCard = await db.card.create({
      data: {
        externalId: 'ext-scan-alt',
        name: 'Roronoa Zoro',
        setCode: 'OP01',
        cardNumber: 'OP01-002',
        color: ['GREEN'],
        type: 'CHARACTER',
        rarity: 'COMMON',
        rawJson: {},
        syncedAt: new Date(),
      },
    });
    altCardId = altCard.id;

    // ── Create a playing room ──────────────────────────────────────────────
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA),
      body: { name: 'Scan Test Room', format: 'STANDARD' },
    });
    roomId = (createRes.json() as { data: { id: string } }).data.id;

    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenB),
      body: { nickname: 'PlayerB' },
    });

    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/start`,
      headers: authHeader(tokenA),
    });
  });

  // ── Auth & participation ──────────────────────────────────────────────────

  it('401 — requires authentication', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/scan/base64`,
      body: { image_base64: TINY_JPEG.toString('base64') },
    });
    expect(res.statusCode).toBe(401);
  });

  it('403 — outsider cannot scan', async () => {
    const outsider = makeTestToken({
      sub: '99999999-0000-0000-0000-000000000099',
      role: 'authenticated',
    });
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockCvHighConfidence(cardId)), { status: 200 }),
    );
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/scan/base64`,
      headers: authHeader(outsider),
      body: { image_base64: TINY_JPEG.toString('base64') },
    });
    expect(res.statusCode).toBe(403);
  });

  // ── Successful identification ─────────────────────────────────────────────

  it('200 — returns identified card on high-confidence match', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockCvHighConfidence(cardId)), { status: 200 }),
    );

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/scan/base64`,
      headers: authHeader(tokenA),
      body: { image_base64: TINY_JPEG.toString('base64') },
    });

    expect(res.statusCode).toBe(200);
    const { data } = res.json() as { data: { match: { id: string }; confidence: number; method: string } };
    expect(data.match?.id).toBe(cardId);
    expect(data.confidence).toBeCloseTo(0.95);
    expect(data.method).toBe('cv_phash');
  });

  it('200 — guest player can also scan', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockCvHighConfidence(cardId)), { status: 200 }),
    );

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/scan/base64`,
      headers: authHeader(tokenB),
      body: { image_base64: TINY_JPEG.toString('base64') },
    });

    expect(res.statusCode).toBe(200);
  });

  it('200 — low-confidence response includes candidates', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockCvLowConfidence(cardId, altCardId)), { status: 200 }),
    );

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/scan/base64`,
      headers: authHeader(tokenA),
      body: { image_base64: TINY_JPEG.toString('base64') },
    });

    expect(res.statusCode).toBe(200);
    const { data } = res.json() as { data: { method: string; candidates: unknown[] } };
    expect(data.method).toBe('cv_low_confidence');
    expect(data.candidates.length).toBeGreaterThan(0);
  });

  // ── CV service errors ─────────────────────────────────────────────────────

  it('503 — when CV service is unreachable', async () => {
    vi.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('ECONNREFUSED'));

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/scan/base64`,
      headers: authHeader(tokenA),
      body: { image_base64: TINY_JPEG.toString('base64') },
    });

    expect(res.statusCode).toBe(503);
  });

  it('503 — when CV service index not loaded', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'Index not loaded' }), { status: 503 }),
    );

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/scan/base64`,
      headers: authHeader(tokenA),
      body: { image_base64: TINY_JPEG.toString('base64') },
    });

    expect(res.statusCode).toBe(503);
  });

  it('422 — when CV service rejects the image', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'Cannot decode image' }), { status: 422 }),
    );

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/scan/base64`,
      headers: authHeader(tokenA),
      body: { image_base64: TINY_JPEG.toString('base64') },
    });

    expect(res.statusCode).toBe(422);
  });

  // ── Input validation ──────────────────────────────────────────────────────

  it('400/422 — rejects invalid base64', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/scan/base64`,
      headers: authHeader(tokenA),
      body: { image_base64: '' },
    });
    expect([400, 422]).toContain(res.statusCode);
  });

  // ── Result structure ──────────────────────────────────────────────────────

  it('result.match includes expected card fields', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockCvHighConfidence(cardId)), { status: 200 }),
    );

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/scan/base64`,
      headers: authHeader(tokenA),
      body: { image_base64: TINY_JPEG.toString('base64') },
    });

    const { data } = res.json() as {
      data: {
        match: { id: string; cardNumber: string; name: string; type: string; colors: string[] };
        confidence: number;
        method: string;
        candidates: unknown[];
      };
    };

    expect(data.match).toMatchObject({
      id: cardId,
      cardNumber: 'OP01-001',
      name: 'Monkey D. Luffy',
      type: 'LEADER',
      colors: ['RED'],
    });
    expect(typeof data.confidence).toBe('number');
    expect(Array.isArray(data.candidates)).toBe(true);
  });
});

// ─── ScanService.textSearchToScanResult ───────────────────────────────────────

describe('ScanService.textSearchToScanResult', async () => {
  const { ScanService } = await import('../services/scan.service.js');

  const card = {
    id: 'card-1',
    cardNumber: 'OP01-001',
    name: 'Luffy',
    imageUrlLocal: 'https://example.com/luffy.jpg',
    type: 'LEADER',
    color: ['RED'],
  };

  it('returns match=null for empty list', () => {
    const result = ScanService.textSearchToScanResult([]);
    expect(result.match).toBeNull();
    expect(result.method).toBe('text_search');
  });

  it('returns first card as match', () => {
    const result = ScanService.textSearchToScanResult([card]);
    expect(result.match?.id).toBe('card-1');
    expect(result.method).toBe('text_search');
    expect(result.confidence).toBe(1.0);
  });

  it('puts remaining cards as candidates', () => {
    const card2 = { ...card, id: 'card-2', cardNumber: 'OP01-002', name: 'Zoro' };
    const card3 = { ...card, id: 'card-3', cardNumber: 'OP01-003', name: 'Nami' };
    const result = ScanService.textSearchToScanResult([card, card2, card3]);
    expect(result.candidates).toHaveLength(2);
  });
});
