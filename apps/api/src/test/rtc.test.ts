import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import type { Redis } from 'ioredis';
import {
  buildTestApp,
  getTestPrisma,
  getTestRedis,
  cleanDb,
  cleanRooms,
  makeTestToken,
  authHeader,
} from './helpers.js';
import { generateTurnCredential } from '../lib/turn-credentials.js';

// ─── Constants ────────────────────────────────────────────────────────────────

const USER_A_ID = '00000000-0000-0000-0000-000000000041';
const USER_B_ID = '00000000-0000-0000-0000-000000000042';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

let app: FastifyInstance;
let db: PrismaClient;
let redis: Redis;

beforeAll(async () => {
  app = await buildTestApp();
  db = getTestPrisma();
  redis = getTestRedis();
});

afterAll(async () => {
  await cleanRooms(redis);
  await cleanDb(db);
  await redis.quit();
  await db.$disconnect();
  await app.close();
});

beforeEach(async () => {
  await cleanRooms(redis);
  await cleanDb(db);
  await db.user.upsert({
    where: { id: USER_A_ID },
    update: {},
    create: { id: USER_A_ID, nickname: 'rtc_user_a' },
  });
  await db.user.upsert({
    where: { id: USER_B_ID },
    update: {},
    create: { id: USER_B_ID, nickname: 'rtc_user_b' },
  });
});

function tokenA() {
  return makeTestToken({ sub: USER_A_ID, email: 'a@rtc.test', role: 'authenticated' });
}

// ─── Unit: generateTurnCredential ────────────────────────────────────────────

describe('generateTurnCredential', () => {
  it('returns username in "<expiry>:<userId>" format', () => {
    const before = Math.floor(Date.now() / 1000);
    const { username, ttl } = generateTurnCredential('user-123', 'secret', 3600);
    const [expiry, ...rest] = username.split(':');
    const expiryNum = Number(expiry);

    expect(rest.join(':')).toBe('user-123');
    expect(expiryNum).toBeGreaterThanOrEqual(before + 3600);
    expect(expiryNum).toBeLessThanOrEqual(before + 3600 + 2); // allow 2 s clock drift
    expect(ttl).toBe(3600);
  });

  it('produces a base64 credential string', () => {
    const { credential } = generateTurnCredential('u', 'mysecret', 60);
    expect(credential).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('different users get different credentials for the same secret', () => {
    const a = generateTurnCredential('alice', 'secret', 60);
    const b = generateTurnCredential('bob', 'secret', 60);
    expect(a.credential).not.toBe(b.credential);
    expect(a.username).not.toBe(b.username);
  });

  it('different secrets produce different credentials for the same user', () => {
    const a = generateTurnCredential('user', 'secret1', 60);
    const b = generateTurnCredential('user', 'secret2', 60);
    expect(a.credential).not.toBe(b.credential);
  });
});

// ─── GET /api/rtc/ice-servers ─────────────────────────────────────────────────

describe('GET /api/rtc/ice-servers', () => {
  it('returns 401 without auth', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/rtc/ice-servers' });
    expect(res.statusCode).toBe(401);
  });

  it('returns ICE server configuration for authenticated user', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/rtc/ice-servers',
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(200);

    const body = res.json<{
      data: {
        iceServers: Array<{
          urls: string[];
          username?: string;
          credential?: string;
        }>;
        ttl: number;
      };
    }>();

    expect(body.data.iceServers).toBeInstanceOf(Array);
    expect(body.data.iceServers.length).toBeGreaterThanOrEqual(2);
    expect(body.data.ttl).toBeGreaterThan(0);
  });

  it('includes at least one STUN server with no credentials', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/rtc/ice-servers',
      headers: authHeader(tokenA()),
    });
    const { iceServers } = res.json<{ data: { iceServers: Array<{ urls: string[]; username?: string }> } }>().data;
    const stunEntry = iceServers.find((s) => s.urls.some((u) => u.startsWith('stun:')));
    expect(stunEntry).toBeDefined();
    expect(stunEntry?.username).toBeUndefined();
  });

  it('includes a TURN entry with username and credential', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/rtc/ice-servers',
      headers: authHeader(tokenA()),
    });
    const { iceServers } = res.json<{
      data: { iceServers: Array<{ urls: string[]; username?: string; credential?: string }> };
    }>().data;

    const turnEntry = iceServers.find((s) => s.urls.some((u) => u.startsWith('turn:')));
    expect(turnEntry).toBeDefined();
    expect(typeof turnEntry?.username).toBe('string');
    expect(typeof turnEntry?.credential).toBe('string');
  });

  it('TURN username embeds the user id and a future expiry', async () => {
    const now = Math.floor(Date.now() / 1000);
    const res = await app.inject({
      method: 'GET',
      url: '/api/rtc/ice-servers',
      headers: authHeader(tokenA()),
    });
    const { iceServers } = res.json<{
      data: { iceServers: Array<{ urls: string[]; username?: string }> };
    }>().data;

    const turnEntry = iceServers.find((s) => s.urls.some((u) => u.startsWith('turn:')));
    const username = turnEntry?.username ?? '';
    const [expiryStr, userId] = username.split(':');
    const expiry = Number(expiryStr);

    expect(userId).toBe(USER_A_ID);
    expect(expiry).toBeGreaterThan(now); // must expire in the future
  });
});

// ─── POST /api/rooms/:id/start ────────────────────────────────────────────────

describe('POST /api/rooms/:id/start', () => {
  it('host can start a full room (status → playing)', async () => {
    // Create room
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Start Test' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    // User B joins
    const tokenB = makeTestToken({ sub: USER_B_ID, email: 'b@rtc.test', role: 'authenticated' });
    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenB),
      payload: {},
    });

    // Host starts
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/start`,
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: { status: string } }>().data.status).toBe('playing');
  });

  it('non-host cannot start the game', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Start Guard' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    const tokenB = makeTestToken({ sub: USER_B_ID, email: 'b@rtc.test', role: 'authenticated' });
    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenB),
      payload: {},
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/start`,
      headers: authHeader(tokenB), // guest, not host
    });
    expect(res.statusCode).toBe(403);
  });

  it('cannot start with only 1 player', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Lonely Room' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/start`,
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(409);
  });

  it('cannot start an already-playing room', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Double Start' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    const tokenB = makeTestToken({ sub: USER_B_ID, email: 'b@rtc.test', role: 'authenticated' });
    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenB),
      payload: {},
    });

    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/start`,
      headers: authHeader(tokenA()),
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/start`,
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(409);
  });
});
