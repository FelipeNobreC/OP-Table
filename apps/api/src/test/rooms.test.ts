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

// ─── Constants ────────────────────────────────────────────────────────────────

const USER_A_ID = '00000000-0000-0000-0000-000000000031';
const USER_B_ID = '00000000-0000-0000-0000-000000000032';
const USER_C_ID = '00000000-0000-0000-0000-000000000033';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

let app: FastifyInstance;
let db: PrismaClient;
let redis: Redis;

async function seedUsers(db: PrismaClient): Promise<void> {
  await db.user.upsert({
    where: { id: USER_A_ID },
    update: {},
    create: { id: USER_A_ID, nickname: 'rooms_user_a' },
  });
  await db.user.upsert({
    where: { id: USER_B_ID },
    update: {},
    create: { id: USER_B_ID, nickname: 'rooms_user_b' },
  });
  await db.user.upsert({
    where: { id: USER_C_ID },
    update: {},
    create: { id: USER_C_ID, nickname: 'rooms_user_c' },
  });
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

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
  await seedUsers(db);
});

// ─── Token helpers ────────────────────────────────────────────────────────────

function tokenA() {
  return makeTestToken({ sub: USER_A_ID, email: 'a@test.com', role: 'authenticated' });
}
function tokenB() {
  return makeTestToken({ sub: USER_B_ID, email: 'b@test.com', role: 'authenticated' });
}
function tokenC() {
  return makeTestToken({ sub: USER_C_ID, email: 'c@test.com', role: 'authenticated' });
}

// ─── POST /api/rooms ──────────────────────────────────────────────────────────

describe('POST /api/rooms', () => {
  it('creates a room and returns 201 with the room data', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Test Room', format: 'STANDARD' },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json<{ data: { id: string; name: string; status: string; players: unknown[] } }>();
    expect(body.data.name).toBe('Test Room');
    expect(body.data.status).toBe('waiting');
    expect(body.data.players).toHaveLength(1);
  });

  it('returns 409 if user already has an active room', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Room 1' },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Room 2' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('returns 404 if user has no profile', async () => {
    const noProfileToken = makeTestToken({
      sub: '00000000-0000-0000-0000-000000000099',
      email: 'noone@test.com',
      role: 'authenticated',
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(noProfileToken),
      payload: { name: 'Ghost Room' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 401 without auth', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { name: 'Room' },
    });
    expect(res.statusCode).toBe(401);
  });
});

// ─── GET /api/rooms ───────────────────────────────────────────────────────────

describe('GET /api/rooms', () => {
  it('lists only waiting rooms with < 2 players', async () => {
    // Create a room
    await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Visible Room' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/rooms',
      headers: authHeader(tokenB()),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ name: string }> }>();
    expect(body.data.some((r) => r.name === 'Visible Room')).toBe(true);
  });

  it('returns empty when no open rooms exist', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: unknown[] }>().data).toHaveLength(0);
  });

  it('paginates with limit', async () => {
    // Create 3 rooms (3 different users would be needed; let's use 1 and check limit)
    await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Room A' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/rooms?limit=1',
      headers: authHeader(tokenB()),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: unknown[]; meta: { hasMore: boolean; cursor: string | null } }>();
    expect(body.data).toHaveLength(1);
    // Only 1 room, so hasMore should be false
    expect(body.meta.hasMore).toBe(false);
  });
});

// ─── POST /api/rooms/:id/join ─────────────────────────────────────────────────

describe('POST /api/rooms/:id/join', () => {
  it('allows a second player to join a waiting room', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Join Test' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenB()),
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { players: Array<{ userId: string }> } }>();
    expect(body.data.players).toHaveLength(2);
    expect(body.data.players.some((p) => p.userId === USER_B_ID)).toBe(true);
  });

  it('rejects joining when room is full', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Full Room' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    // User B joins → room is full
    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenB()),
      payload: {},
    });

    // User C tries to join → 409
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenC()),
      payload: {},
    });
    expect(res.statusCode).toBe(409);
  });

  it('rejects if user is already in the room', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Dup Join' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenA()),  // host tries to join again
      payload: {},
    });
    expect(res.statusCode).toBe(409);
  });

  it('rejects if user is already in another room', async () => {
    // A creates a room, B creates another room
    await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Room A' },
    });
    const createdB = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenB()),
      payload: { name: 'Room B' },
    });
    const roomBId = createdB.json<{ data: { id: string } }>().data.id;

    // C joins Room A
    const createdA2 = await app.inject({ method: 'GET', url: '/api/rooms', headers: authHeader(tokenC()) });
    const roomAId = createdA2.json<{ data: Array<{ id: string; name: string }> }>().data.find(
      (r) => r.name === 'Room A',
    )!.id;

    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomAId}/join`,
      headers: authHeader(tokenC()),
      payload: {},
    });

    // C tries to join Room B as well → 409
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomBId}/join`,
      headers: authHeader(tokenC()),
      payload: {},
    });
    expect(res.statusCode).toBe(409);
  });

  it('returns 404 for non-existent room', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms/00000000-0000-0000-0000-000000000000/join',
      headers: authHeader(tokenA()),
      payload: {},
    });
    expect(res.statusCode).toBe(404);
  });
});

// ─── POST /api/rooms/:id/leave ────────────────────────────────────────────────

describe('POST /api/rooms/:id/leave', () => {
  it('non-host player leaves and room still exists with 1 player', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Leave Test' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenB()),
      payload: {},
    });

    const leave = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/leave`,
      headers: authHeader(tokenB()),
    });
    expect(leave.statusCode).toBe(204);

    // Room should still exist with just User A
    const get = await app.inject({
      method: 'GET',
      url: `/api/rooms/${roomId}`,
      headers: authHeader(tokenA()),
    });
    expect(get.statusCode).toBe(200);
    const body = get.json<{ data: { players: Array<{ userId: string }> } }>();
    expect(body.data.players).toHaveLength(1);
    expect(body.data.players[0]?.userId).toBe(USER_A_ID);
  });

  it('host leaving destroys the room', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Destroy Room' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenB()),
      payload: {},
    });

    // Host leaves → room is destroyed
    const leave = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/leave`,
      headers: authHeader(tokenA()),
    });
    expect(leave.statusCode).toBe(204);

    // Room no longer exists
    const get = await app.inject({
      method: 'GET',
      url: `/api/rooms/${roomId}`,
      headers: authHeader(tokenB()),
    });
    expect(get.statusCode).toBe(404);
  });

  it('returns 403 if user is not in the room', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Not Mine' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/leave`,
      headers: authHeader(tokenB()),
    });
    expect(res.statusCode).toBe(403);
  });

  it('after leaving, user can create a new room', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Temp Room' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/leave`,
      headers: authHeader(tokenA()),
    });

    // Now A should be able to create another room
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'New Room' },
    });
    expect(res.statusCode).toBe(201);
  });
});

// ─── GET /api/rooms/:id ───────────────────────────────────────────────────────

describe('GET /api/rooms/:id', () => {
  it('returns room detail', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA()),
      payload: { name: 'Detail Room' },
    });
    const roomId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'GET',
      url: `/api/rooms/${roomId}`,
      headers: authHeader(tokenB()),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: { name: string } }>().data.name).toBe('Detail Room');
  });

  it('returns 404 for unknown room', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/rooms/00000000-0000-0000-0000-000000000000',
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(404);
  });
});

// ─── WebSocket auth (HTTP upgrade check) ─────────────────────────────────────

describe('WebSocket /ws/rooms/:id', () => {
  it('rejects upgrade without token (401)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/ws/rooms/00000000-0000-0000-0000-000000000000',
    });
    // WS upgrade without auth → 401
    expect(res.statusCode).toBe(401);
  });

  it('rejects upgrade with invalid token (401)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/ws/rooms/00000000-0000-0000-0000-000000000000?token=bad.token.here',
    });
    expect(res.statusCode).toBe(401);
  });
});
