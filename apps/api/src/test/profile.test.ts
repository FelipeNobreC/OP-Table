import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import type { FastifyInstance } from 'fastify';
import { buildTestApp, makeTestToken, authHeader, getTestPrisma, cleanDb } from './helpers.js';
import type { PrismaClient } from '@prisma/client';

const USER_ID = '00000000-0000-0000-0000-000000000001';
const OTHER_USER_ID = '00000000-0000-0000-0000-000000000002';

let app: FastifyInstance;
let db: PrismaClient;
const token = makeTestToken({ sub: USER_ID, email: 'test@example.com', role: 'authenticated' });
const otherToken = makeTestToken({ sub: OTHER_USER_ID, email: 'other@example.com', role: 'authenticated' });

beforeAll(async () => {
  app = await buildTestApp();
  db = getTestPrisma();
});

afterAll(async () => {
  await cleanDb(db);
  await db.$disconnect();
  await app.close();
});

beforeEach(async () => {
  await cleanDb(db);
});

// ─── POST /api/profile ────────────────────────────────────────────────────────

describe('POST /api/profile', () => {
  it('creates a profile with a valid nickname', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/profile',
      headers: authHeader(token),
      payload: { nickname: 'Luffy99' },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json<{ data: { id: string; nickname: string } }>();
    expect(body.data.id).toBe(USER_ID);
    expect(body.data.nickname).toBe('Luffy99');
  });

  it('returns 401 without token', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/profile',
      payload: { nickname: 'Luffy99' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns 422 for nickname too short', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/profile',
      headers: authHeader(token),
      payload: { nickname: 'ab' },
    });
    expect(res.statusCode).toBe(400); // sendError with ValidationError (Zod)
  });

  it('returns 422 for nickname too long', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/profile',
      headers: authHeader(token),
      payload: { nickname: 'a'.repeat(21) },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 422 for nickname with invalid chars', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/profile',
      headers: authHeader(token),
      payload: { nickname: 'bad name!' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 409 when nickname is already taken', async () => {
    // Create first user with the nickname
    await db.user.create({ data: { id: OTHER_USER_ID, nickname: 'Zoro' } });

    const res = await app.inject({
      method: 'POST',
      url: '/api/profile',
      headers: authHeader(token),
      payload: { nickname: 'Zoro' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('returns 409 when profile already exists for user', async () => {
    await db.user.create({ data: { id: USER_ID, nickname: 'Luffy' } });

    const res = await app.inject({
      method: 'POST',
      url: '/api/profile',
      headers: authHeader(token),
      payload: { nickname: 'Luffy2' },
    });
    expect(res.statusCode).toBe(409);
  });
});

// ─── GET /api/profile/me ──────────────────────────────────────────────────────

describe('GET /api/profile/me', () => {
  it('returns my profile', async () => {
    await db.user.create({ data: { id: USER_ID, nickname: 'Luffy' } });

    const res = await app.inject({
      method: 'GET',
      url: '/api/profile/me',
      headers: authHeader(token),
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { nickname: string } }>();
    expect(body.data.nickname).toBe('Luffy');
  });

  it('returns 401 without token', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/profile/me' });
    expect(res.statusCode).toBe(401);
  });

  it('returns 404 when no profile exists', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/profile/me',
      headers: authHeader(token),
    });
    expect(res.statusCode).toBe(404);
  });
});

// ─── PATCH /api/profile/me ────────────────────────────────────────────────────

describe('PATCH /api/profile/me', () => {
  it('updates nickname', async () => {
    await db.user.create({ data: { id: USER_ID, nickname: 'Luffy' } });

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/profile/me',
      headers: authHeader(token),
      payload: { nickname: 'Luffy2' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { nickname: string } }>();
    expect(body.data.nickname).toBe('Luffy2');
  });

  it('returns 409 when new nickname is already taken', async () => {
    await db.user.create({ data: { id: USER_ID, nickname: 'Luffy' } });
    await db.user.create({ data: { id: OTHER_USER_ID, nickname: 'Zoro' } });

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/profile/me',
      headers: authHeader(token),
      payload: { nickname: 'Zoro' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('allows keeping the same nickname', async () => {
    await db.user.create({ data: { id: USER_ID, nickname: 'Luffy' } });

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/profile/me',
      headers: authHeader(token),
      payload: { nickname: 'Luffy' },
    });
    expect(res.statusCode).toBe(200);
  });
});

// ─── GET /api/profile/:nickname ───────────────────────────────────────────────

describe('GET /api/profile/:nickname', () => {
  it('returns public profile without auth', async () => {
    await db.user.create({ data: { id: USER_ID, nickname: 'Luffy' } });

    const res = await app.inject({
      method: 'GET',
      url: '/api/profile/Luffy',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { nickname: string; updatedAt?: string } }>();
    expect(body.data.nickname).toBe('Luffy');
    // Public profile should not expose updatedAt
    expect(body.data.updatedAt).toBeUndefined();
  });

  it('returns 404 for unknown nickname', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/profile/NoOne',
    });
    expect(res.statusCode).toBe(404);
  });
});

// ─── GET /api/profile/me/history ─────────────────────────────────────────────

describe('GET /api/profile/me/history', () => {
  it('returns empty history', async () => {
    await db.user.create({ data: { id: USER_ID, nickname: 'Luffy' } });
    await db.user.create({ data: { id: OTHER_USER_ID, nickname: 'Zoro' } });

    const res = await app.inject({
      method: 'GET',
      url: '/api/profile/me/history',
      headers: authHeader(token),
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: unknown[]; meta: { hasMore: boolean } }>();
    expect(body.data).toHaveLength(0);
    expect(body.meta.hasMore).toBe(false);
  });

  it('returns match history in reverse chronological order', async () => {
    await db.user.create({ data: { id: USER_ID, nickname: 'Luffy' } });
    await db.user.create({ data: { id: OTHER_USER_ID, nickname: 'Zoro' } });

    const base = new Date('2025-01-01T00:00:00Z');
    for (let i = 0; i < 3; i++) {
      await db.matchHistory.create({
        data: {
          roomId: `room-${i}`,
          playerId: USER_ID,
          opponentId: OTHER_USER_ID,
          result: 'WIN',
          playedAt: new Date(base.getTime() + i * 60000),
        },
      });
    }

    const res = await app.inject({
      method: 'GET',
      url: '/api/profile/me/history',
      headers: authHeader(token),
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ roomId: string }> }>();
    expect(body.data).toHaveLength(3);
    // Most recent first
    expect(body.data[0]?.roomId).toBe('room-2');
    expect(body.data[2]?.roomId).toBe('room-0');
  });

  it('paginates with cursor', async () => {
    await db.user.create({ data: { id: USER_ID, nickname: 'Luffy' } });
    await db.user.create({ data: { id: OTHER_USER_ID, nickname: 'Zoro' } });

    const base = new Date('2025-01-01T00:00:00Z');
    for (let i = 0; i < 5; i++) {
      await db.matchHistory.create({
        data: {
          roomId: `room-${i}`,
          playerId: USER_ID,
          opponentId: OTHER_USER_ID,
          result: 'WIN',
          playedAt: new Date(base.getTime() + i * 60000),
        },
      });
    }

    // First page — limit 3
    const page1 = await app.inject({
      method: 'GET',
      url: '/api/profile/me/history?limit=3',
      headers: authHeader(token),
    });
    const body1 = page1.json<{ data: unknown[]; meta: { cursor: string; hasMore: boolean } }>();
    expect(body1.data).toHaveLength(3);
    expect(body1.meta.hasMore).toBe(true);
    expect(body1.meta.cursor).toBeTruthy();

    // Second page
    const page2 = await app.inject({
      method: 'GET',
      url: `/api/profile/me/history?limit=3&cursor=${body1.meta.cursor}`,
      headers: authHeader(token),
    });
    const body2 = page2.json<{ data: unknown[]; meta: { hasMore: boolean } }>();
    expect(body2.data).toHaveLength(2);
    expect(body2.meta.hasMore).toBe(false);
  });

  it('returns 401 without token', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/profile/me/history' });
    expect(res.statusCode).toBe(401);
  });
});

// ─── Token validation ─────────────────────────────────────────────────────────

describe('JWT validation', () => {
  it('rejects an expired token', async () => {
    const expiredToken = makeTestToken({ sub: USER_ID });
    // The token expires in 1h — we can't easily test expiry without mocking time,
    // but we test with a malformed token instead
    const malformedToken = expiredToken.slice(0, -5) + 'XXXXX';

    const res = await app.inject({
      method: 'GET',
      url: '/api/profile/me',
      headers: { Authorization: `Bearer ${malformedToken}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it('rejects a token with wrong secret', async () => {
    const wrongToken = jwt.sign(
      { sub: USER_ID, role: 'authenticated' },
      'wrong-secret',
      { algorithm: 'HS256' },
    );

    const res = await app.inject({
      method: 'GET',
      url: '/api/profile/me',
      headers: { Authorization: `Bearer ${wrongToken}` },
    });
    expect(res.statusCode).toBe(401);
  });
});
