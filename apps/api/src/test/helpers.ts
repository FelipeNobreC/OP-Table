import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import jwt from 'jsonwebtoken';
import type { FastifyInstance } from 'fastify';

// ─── Test DB client ───────────────────────────────────────────────────────────

export function getTestPrisma(): PrismaClient {
  const url = process.env['DATABASE_URL_TEST'] ?? process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL_TEST (or DATABASE_URL) must be set for tests');

  return new PrismaClient({
    datasources: { db: { url } },
    log: [],
  });
}

// ─── JWT helpers ──────────────────────────────────────────────────────────────

const TEST_JWT_SECRET =
  process.env['SUPABASE_JWT_SECRET'] ?? 'test-jwt-secret-32-chars-minimum!!';

export function makeTestToken(
  payload: { sub: string; email?: string; role?: string } = {
    sub: '00000000-0000-0000-0000-000000000001',
    email: 'test@example.com',
    role: 'authenticated',
  },
): string {
  return jwt.sign({ ...payload, iat: Math.floor(Date.now() / 1000) }, TEST_JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });
}

export function authHeader(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

// ─── DB cleanup ───────────────────────────────────────────────────────────────

/** Remove all rows (user-related tables + cards). Full reset. */
export async function cleanDb(db: PrismaClient): Promise<void> {
  await db.$executeRaw`
    TRUNCATE TABLE
      match_history, deck_cards, decks, reports, user_blocks, users
    RESTART IDENTITY CASCADE
  `;
}

/** Remove only card-related rows (for card test isolation). */
export async function cleanCards(db: PrismaClient): Promise<void> {
  await db.$executeRaw`
    TRUNCATE TABLE deck_cards, decks, cards, card_sets
    RESTART IDENTITY CASCADE
  `;
}

// ─── Redis helpers ────────────────────────────────────────────────────────────

export function getTestRedis(): Redis {
  const url = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
  return new Redis(url, { lazyConnect: false, enableReadyCheck: false });
}

/**
 * Removes all room-related Redis keys: room:*, rooms:public, user:*:active_room.
 */
export async function cleanRooms(redis: Redis): Promise<void> {
  const patterns = ['room:*', 'user:*:active_room'];
  const toDelete: string[] = ['rooms:public'];

  for (const pattern of patterns) {
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
      cursor = next;
      toDelete.push(...keys);
    } while (cursor !== '0');
  }

  if (toDelete.length > 0) {
    await redis.del(...toDelete);
  }
}

/**
 * Removes all game-state Redis keys: game:*:state
 */
export async function cleanGameState(redis: Redis): Promise<void> {
  let cursor = '0';
  const toDelete: string[] = [];
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', 'game:*:state', 'COUNT', 100);
    cursor = next;
    toDelete.push(...keys);
  } while (cursor !== '0');

  if (toDelete.length > 0) {
    await redis.del(...toDelete);
  }
}

// ─── App factory for tests ────────────────────────────────────────────────────

export async function buildTestApp(): Promise<FastifyInstance> {
  // Set required env vars before importing app
  process.env['SUPABASE_JWT_SECRET'] = TEST_JWT_SECRET;
  process.env['NODE_ENV'] = 'test';

  // Lazy import to pick up env overrides
  const { buildApp } = await import('../app.js');
  const app = await buildApp();
  await app.ready();
  return app;
}
