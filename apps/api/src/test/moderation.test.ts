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
  cleanGameState,
  makeTestToken,
  authHeader,
} from './helpers.js';

// ─── Constants ────────────────────────────────────────────────────────────────

const USER_A_ID = '00000000-0000-0000-0000-000000000071';
const USER_B_ID = '00000000-0000-0000-0000-000000000072';
const USER_C_ID = '00000000-0000-0000-0000-000000000073';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

let app: FastifyInstance;
let db: PrismaClient;
let redis: Redis;
let tokenA: string;
let tokenB: string;
let tokenC: string;

async function seedUsers(): Promise<void> {
  await db.user.upsert({
    where: { id: USER_A_ID },
    update: {},
    create: { id: USER_A_ID, nickname: 'mod_user_a' },
  });
  await db.user.upsert({
    where: { id: USER_B_ID },
    update: {},
    create: { id: USER_B_ID, nickname: 'mod_user_b' },
  });
  await db.user.upsert({
    where: { id: USER_C_ID },
    update: {},
    create: { id: USER_C_ID, nickname: 'mod_user_c' },
  });
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

beforeAll(async () => {
  app = await buildTestApp();
  db = getTestPrisma();
  redis = getTestRedis();
  tokenA = makeTestToken({ sub: USER_A_ID });
  tokenB = makeTestToken({ sub: USER_B_ID });
  tokenC = makeTestToken({ sub: USER_C_ID });
});

afterAll(async () => {
  await cleanDb(db);
  await cleanRooms(redis);
  await redis.quit();
  await db.$disconnect();
  await app.close();
});

beforeEach(async () => {
  // Clean up moderation + room/game state between tests
  await db.report.deleteMany({});
  await db.userBlock.deleteMany({});
  await cleanRooms(redis);
  await cleanGameState(redis);
  await seedUsers();
});

// ─── Reports ──────────────────────────────────────────────────────────────────

describe('POST /api/reports', () => {
  it('201 — creates a report', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/reports',
      headers: authHeader(tokenA),
      payload: {
        reportedUserId: USER_B_ID,
        reason: 'Unsportsmanlike conduct',
        details: 'They were very rude in chat',
      },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json<{ data: { id: string } }>();
    expect(body.data.id).toBeTypeOf('string');

    // Verify it was persisted
    const report = await db.report.findUnique({ where: { id: body.data.id } });
    expect(report).not.toBeNull();
    expect(report?.reporterId).toBe(USER_A_ID);
    expect(report?.reportedUserId).toBe(USER_B_ID);
    expect(report?.status).toBe('PENDING');
  });

  it('201 — creates a report with optional roomId', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/reports',
      headers: authHeader(tokenA),
      payload: {
        reportedUserId: USER_B_ID,
        roomId: '00000000-0000-0000-0000-000000000099',
        reason: 'Cheating during game',
      },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json<{ data: { id: string } }>();
    const report = await db.report.findUnique({ where: { id: body.data.id } });
    expect(report?.roomId).toBe('00000000-0000-0000-0000-000000000099');
  });

  it('403 — cannot report yourself', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/reports',
      headers: authHeader(tokenA),
      payload: {
        reportedUserId: USER_A_ID,
        reason: 'Self-report attempt',
      },
    });

    expect(res.statusCode).toBe(403);
  });

  it('404 — reported user does not exist', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/reports',
      headers: authHeader(tokenA),
      payload: {
        reportedUserId: '00000000-0000-0000-0000-000000000099',
        reason: 'Some reason',
      },
    });

    expect(res.statusCode).toBe(404);
  });

  it('400 — reason too short', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/reports',
      headers: authHeader(tokenA),
      payload: {
        reportedUserId: USER_B_ID,
        reason: 'no', // < 3 chars
      },
    });

    expect(res.statusCode).toBe(400);
  });

  it('400 — missing required fields', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/reports',
      headers: authHeader(tokenA),
      payload: { reason: 'Only reason, no target' },
    });

    expect(res.statusCode).toBe(400);
  });

  it('401 — unauthenticated request rejected', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/reports',
      payload: {
        reportedUserId: USER_B_ID,
        reason: 'Some reason',
      },
    });

    expect(res.statusCode).toBe(401);
  });

  it('sanitizes HTML in reason field', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/reports',
      headers: authHeader(tokenA),
      payload: {
        reportedUserId: USER_B_ID,
        reason: '<script>alert("xss")</script>bad behavior',
      },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json<{ data: { id: string } }>();
    const report = await db.report.findUnique({ where: { id: body.data.id } });
    expect(report?.reason).not.toContain('<script>');
    expect(report?.reason).toContain('bad behavior');
  });
});

// ─── Blocks ───────────────────────────────────────────────────────────────────

describe('POST /api/users/:id/block', () => {
  it('204 — blocks a user', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/users/${USER_B_ID}/block`,
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(204);

    const block = await db.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId: USER_A_ID, blockedId: USER_B_ID } },
    });
    expect(block).not.toBeNull();
  });

  it('204 — blocking twice is idempotent', async () => {
    // First block
    await app.inject({
      method: 'POST',
      url: `/api/users/${USER_B_ID}/block`,
      headers: authHeader(tokenA),
    });

    // Second block — should still return 204
    const res = await app.inject({
      method: 'POST',
      url: `/api/users/${USER_B_ID}/block`,
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(204);

    // Should only have one block record
    const count = await db.userBlock.count({
      where: { blockerId: USER_A_ID, blockedId: USER_B_ID },
    });
    expect(count).toBe(1);
  });

  it('403 — cannot block yourself', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/users/${USER_A_ID}/block`,
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(403);
  });

  it('404 — target user does not exist', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/users/00000000-0000-0000-0000-000000000099/block`,
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(404);
  });

  it('400 — invalid UUID', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/users/not-a-uuid/block',
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(400);
  });

  it('401 — unauthenticated', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/users/${USER_B_ID}/block`,
    });

    expect(res.statusCode).toBe(401);
  });
});

describe('DELETE /api/users/:id/block', () => {
  it('204 — unblocks a user', async () => {
    // Seed a block first
    await db.userBlock.create({ data: { blockerId: USER_A_ID, blockedId: USER_B_ID } });

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/users/${USER_B_ID}/block`,
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(204);

    const block = await db.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId: USER_A_ID, blockedId: USER_B_ID } },
    });
    expect(block).toBeNull();
  });

  it('404 — unblocking a user you never blocked', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/users/${USER_B_ID}/block`,
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(404);
  });

  it('401 — unauthenticated', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/users/${USER_B_ID}/block`,
    });

    expect(res.statusCode).toBe(401);
  });
});

describe('GET /api/users/me/blocks', () => {
  it('200 — returns empty list when no blocks', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/users/me/blocks',
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: unknown[] }>();
    expect(body.data).toEqual([]);
  });

  it('200 — returns list of blocked users', async () => {
    await db.userBlock.create({ data: { blockerId: USER_A_ID, blockedId: USER_B_ID } });
    await db.userBlock.create({ data: { blockerId: USER_A_ID, blockedId: USER_C_ID } });

    const res = await app.inject({
      method: 'GET',
      url: '/api/users/me/blocks',
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ blockedId: string; nickname: string; createdAt: string }> }>();
    expect(body.data).toHaveLength(2);

    const ids = body.data.map((b) => b.blockedId);
    expect(ids).toContain(USER_B_ID);
    expect(ids).toContain(USER_C_ID);

    // Each entry has all required fields
    for (const entry of body.data) {
      expect(entry.blockedId).toBeTypeOf('string');
      expect(entry.nickname).toBeTypeOf('string');
      expect(entry.createdAt).toBeTypeOf('string');
    }
  });

  it('200 — only returns MY blocks, not blocks by other users', async () => {
    // B blocks A — should not appear in A's list
    await db.userBlock.create({ data: { blockerId: USER_B_ID, blockedId: USER_A_ID } });

    const res = await app.inject({
      method: 'GET',
      url: '/api/users/me/blocks',
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: unknown[] }>();
    expect(body.data).toHaveLength(0);
  });

  it('401 — unauthenticated', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/users/me/blocks',
    });

    expect(res.statusCode).toBe(401);
  });
});

// ─── Block enforcement — join room ────────────────────────────────────────────

describe('Block enforcement in rooms', () => {
  it('403 — blocked user cannot join room of the blocker', async () => {
    // A blocks B
    await db.userBlock.create({ data: { blockerId: USER_A_ID, blockedId: USER_B_ID } });

    // A creates a room
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA),
      payload: { name: 'Block Test Room', format: 'STANDARD' },
    });
    expect(createRes.statusCode).toBe(201);
    const { data: room } = createRes.json<{ data: { id: string } }>();

    // B tries to join
    const joinRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/join`,
      headers: authHeader(tokenB),
      payload: {},
    });

    expect(joinRes.statusCode).toBe(403);

    // Cleanup: A leaves to not pollute other tests
    await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/leave`,
      headers: authHeader(tokenA),
    });
  });

  it('403 — if B blocks A, B cannot join A\'s room', async () => {
    // B blocks A (mutual block is symmetric)
    await db.userBlock.create({ data: { blockerId: USER_B_ID, blockedId: USER_A_ID } });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA),
      payload: { name: 'Mutual Block Room', format: 'STANDARD' },
    });
    expect(createRes.statusCode).toBe(201);
    const { data: room } = createRes.json<{ data: { id: string } }>();

    const joinRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/join`,
      headers: authHeader(tokenB),
      payload: {},
    });

    expect(joinRes.statusCode).toBe(403);

    await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/leave`,
      headers: authHeader(tokenA),
    });
  });

  it('200 — unblocked user can join after block is removed', async () => {
    // A blocks B, then unblocks
    await db.userBlock.create({ data: { blockerId: USER_A_ID, blockedId: USER_B_ID } });
    await db.userBlock.deleteMany({ where: { blockerId: USER_A_ID, blockedId: USER_B_ID } });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA),
      payload: { name: 'Unblock Test Room', format: 'STANDARD' },
    });
    expect(createRes.statusCode).toBe(201);
    const { data: room } = createRes.json<{ data: { id: string } }>();

    const joinRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/join`,
      headers: authHeader(tokenB),
      payload: {},
    });

    expect(joinRes.statusCode).toBe(200);

    // Cleanup
    await app.inject({ method: 'POST', url: `/api/rooms/${room.id}/leave`, headers: authHeader(tokenB) });
    await app.inject({ method: 'POST', url: `/api/rooms/${room.id}/leave`, headers: authHeader(tokenA) });
  });
});

// ─── Kick ─────────────────────────────────────────────────────────────────────

describe('POST /api/rooms/:id/kick', () => {
  async function createRoomWithTwoPlayers(): Promise<{ roomId: string }> {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA),
      payload: { name: 'Kick Test Room', format: 'STANDARD' },
    });
    expect(createRes.statusCode).toBe(201);
    const { data: room } = createRes.json<{ data: { id: string } }>();

    const joinRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/join`,
      headers: authHeader(tokenB),
      payload: {},
    });
    expect(joinRes.statusCode).toBe(200);

    return { roomId: room.id };
  }

  it('204 — host can kick a player', async () => {
    const { roomId } = await createRoomWithTwoPlayers();

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/kick`,
      headers: authHeader(tokenA),
      payload: { userId: USER_B_ID },
    });

    expect(res.statusCode).toBe(204);

    // Player B should no longer be in the room
    const roomRes = await app.inject({
      method: 'GET',
      url: `/api/rooms/${roomId}`,
      headers: authHeader(tokenA),
    });
    const { data: updatedRoom } = roomRes.json<{ data: { players: Array<{ userId: string }> } }>();
    const playerIds = updatedRoom.players.map((p) => p.userId);
    expect(playerIds).not.toContain(USER_B_ID);

    // Cleanup
    await app.inject({ method: 'POST', url: `/api/rooms/${roomId}/leave`, headers: authHeader(tokenA) });
  });

  it('403 — non-host cannot kick', async () => {
    const { roomId } = await createRoomWithTwoPlayers();

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/kick`,
      headers: authHeader(tokenB), // B is not host
      payload: { userId: USER_A_ID },
    });

    expect(res.statusCode).toBe(403);

    // Cleanup
    await app.inject({ method: 'POST', url: `/api/rooms/${roomId}/leave`, headers: authHeader(tokenB) });
    await app.inject({ method: 'POST', url: `/api/rooms/${roomId}/leave`, headers: authHeader(tokenA) });
  });

  it('403 — host cannot kick themselves', async () => {
    const { roomId } = await createRoomWithTwoPlayers();

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/kick`,
      headers: authHeader(tokenA),
      payload: { userId: USER_A_ID },
    });

    expect(res.statusCode).toBe(403);

    // Cleanup
    await app.inject({ method: 'POST', url: `/api/rooms/${roomId}/leave`, headers: authHeader(tokenB) });
    await app.inject({ method: 'POST', url: `/api/rooms/${roomId}/leave`, headers: authHeader(tokenA) });
  });

  it('404 — kicking a user not in the room', async () => {
    const { roomId } = await createRoomWithTwoPlayers();

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/kick`,
      headers: authHeader(tokenA),
      payload: { userId: USER_C_ID }, // C is not in room
    });

    expect(res.statusCode).toBe(404);

    // Cleanup
    await app.inject({ method: 'POST', url: `/api/rooms/${roomId}/leave`, headers: authHeader(tokenB) });
    await app.inject({ method: 'POST', url: `/api/rooms/${roomId}/leave`, headers: authHeader(tokenA) });
  });

  it('403 — kicked player cannot rejoin', async () => {
    const { roomId } = await createRoomWithTwoPlayers();

    // Kick B
    const kickRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/kick`,
      headers: authHeader(tokenA),
      payload: { userId: USER_B_ID },
    });
    expect(kickRes.statusCode).toBe(204);

    // B tries to rejoin
    const rejoinRes = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/join`,
      headers: authHeader(tokenB),
      payload: {},
    });
    expect(rejoinRes.statusCode).toBe(403);

    // Cleanup
    await app.inject({ method: 'POST', url: `/api/rooms/${roomId}/leave`, headers: authHeader(tokenA) });
  });
});

// ─── Panic ────────────────────────────────────────────────────────────────────

describe('POST /api/rooms/:id/panic', () => {
  it('204 — room participant can trigger panic', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA),
      payload: { name: 'Panic Test Room', format: 'STANDARD' },
    });
    expect(createRes.statusCode).toBe(201);
    const { data: room } = createRes.json<{ data: { id: string } }>();

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/panic`,
      headers: authHeader(tokenA),
    });

    expect(res.statusCode).toBe(204);
  });

  it('403 — non-participant cannot trigger panic', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA),
      payload: { name: 'Panic Guard Room', format: 'STANDARD' },
    });
    expect(createRes.statusCode).toBe(201);
    const { data: room } = createRes.json<{ data: { id: string } }>();

    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/panic`,
      headers: authHeader(tokenC), // C is not in the room
    });

    expect(res.statusCode).toBe(403);

    // Cleanup
    await app.inject({ method: 'POST', url: `/api/rooms/${room.id}/leave`, headers: authHeader(tokenA) });
  });
});
