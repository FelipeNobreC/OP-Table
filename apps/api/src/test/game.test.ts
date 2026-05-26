/**
 * Step 7 — Authoritative Game State tests
 *
 * Tests:
 *  1. GameService unit tests (pure logic, no HTTP)
 *  2. REST endpoint tests (POST /api/rooms/:id/end)
 *  3. WS game_action integration tests
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  buildTestApp,
  makeTestToken,
  authHeader,
  getTestPrisma,
  getTestRedis,
  cleanDb,
  cleanRooms,
  cleanGameState,
} from './helpers.js';
import { GameService } from '../services/game.service.js';
import { GameRepository } from '../repositories/game.repository.js';
import type { GameState } from '../types/game.js';
import { INITIAL_LIFE } from '../types/game.js';

// ─── Shared test IDs ──────────────────────────────────────────────────────────

const USER_A = '10000000-0000-0000-0000-000000000001';
const USER_B = '10000000-0000-0000-0000-000000000002';
const ROOM_ID = 'aaaaaaaa-0000-0000-0000-000000000001';

const tokenA = makeTestToken({ sub: USER_A, email: 'a@test.com', role: 'authenticated' });
const tokenB = makeTestToken({ sub: USER_B, email: 'b@test.com', role: 'authenticated' });

// ─────────────────────────────────────────────────────────────────────────────
// 1. GameService unit tests
// ─────────────────────────────────────────────────────────────────────────────

describe('GameService — initializeGame', () => {
  let gameService: GameService;
  let gameRepo: GameRepository;

  beforeAll(async () => {
    const redis = getTestRedis();
    const db = getTestPrisma();
    gameService = new GameService(redis, db);
    gameRepo = new GameRepository(redis);
    await cleanGameState(redis);
  });

  it('creates game state with correct defaults', async () => {
    const state = await gameService.initializeGame(ROOM_ID, [USER_A, USER_B]);

    expect(state.roomId).toBe(ROOM_ID);
    expect(state.playerIds).toEqual([USER_A, USER_B]);
    expect(state.status).toBe('active');
    expect(state.turnPlayerId).toBe(USER_A); // host (offerer) goes first
    expect(state.turnNumber).toBe(1);
    expect(state.lifeCounters[USER_A]).toBe(INITIAL_LIFE);
    expect(state.lifeCounters[USER_B]).toBe(INITIAL_LIFE);
    expect(state.timer).toBeNull();
    expect(state.log).toHaveLength(0);
  });

  it('persists the game state in Redis', async () => {
    await gameService.initializeGame(ROOM_ID, [USER_A, USER_B]);
    const stored = await gameRepo.get(ROOM_ID);
    expect(stored).not.toBeNull();
    expect(stored?.status).toBe('active');
  });
});

describe('GameService — applyAction', () => {
  let gameService: GameService;
  let redis: ReturnType<typeof getTestRedis>;

  beforeAll(async () => {
    redis = getTestRedis();
    const db = getTestPrisma();
    gameService = new GameService(redis, db);
  });

  beforeEach(async () => {
    await cleanGameState(redis);
    // Seed a fresh active game state
    await gameService.initializeGame(ROOM_ID, [USER_A, USER_B]);
  });

  it('set_life — updates the target player life counter', async () => {
    const next = await gameService.applyAction(ROOM_ID, USER_A, {
      type: 'set_life',
      targetPlayerId: USER_A,
      value: 3,
    });
    expect(next.lifeCounters[USER_A]).toBe(3);
    expect(next.lifeCounters[USER_B]).toBe(INITIAL_LIFE);
  });

  it('set_life — can set opponent life counter', async () => {
    const next = await gameService.applyAction(ROOM_ID, USER_A, {
      type: 'set_life',
      targetPlayerId: USER_B,
      value: 0,
    });
    expect(next.lifeCounters[USER_B]).toBe(0);
  });

  it('set_life — rejects invalid targetPlayerId', async () => {
    await expect(
      gameService.applyAction(ROOM_ID, USER_A, {
        type: 'set_life',
        targetPlayerId: '99999999-0000-0000-0000-000000000099',
        value: 3,
      }),
    ).rejects.toThrow();
  });

  it('pass_turn — transfers turn to the other player and increments turnNumber', async () => {
    const next = await gameService.applyAction(ROOM_ID, USER_A, { type: 'pass_turn' });
    expect(next.turnPlayerId).toBe(USER_B);
    expect(next.turnNumber).toBe(2);
  });

  it('pass_turn — clears any active timer', async () => {
    // First start a timer
    await gameService.applyAction(ROOM_ID, USER_A, {
      type: 'start_timer',
      durationSeconds: 60,
    });
    // Then pass the turn
    const next = await gameService.applyAction(ROOM_ID, USER_A, { type: 'pass_turn' });
    expect(next.timer).toBeNull();
  });

  it('pass_turn — rejects if it is not the player\'s turn', async () => {
    await expect(
      gameService.applyAction(ROOM_ID, USER_B, { type: 'pass_turn' }),
    ).rejects.toThrow();
  });

  it('add_log_entry — appends an entry with the correct author', async () => {
    const next = await gameService.applyAction(ROOM_ID, USER_A, {
      type: 'add_log_entry',
      text: 'Played OP01-001 leader',
    });
    expect(next.log).toHaveLength(1);
    expect(next.log[0]!.authorId).toBe(USER_A);
    expect(next.log[0]!.text).toBe('Played OP01-001 leader');
  });

  it('start_timer — sets a timer on the state', async () => {
    const next = await gameService.applyAction(ROOM_ID, USER_A, {
      type: 'start_timer',
      durationSeconds: 120,
    });
    expect(next.timer).not.toBeNull();
    expect(next.timer?.durationSeconds).toBe(120);
  });

  it('stop_timer — clears an active timer', async () => {
    await gameService.applyAction(ROOM_ID, USER_A, {
      type: 'start_timer',
      durationSeconds: 30,
    });
    const next = await gameService.applyAction(ROOM_ID, USER_A, { type: 'stop_timer' });
    expect(next.timer).toBeNull();
  });

  it('rejects action if game state not found', async () => {
    await expect(
      gameService.applyAction('nonexistent-room-id', USER_A, { type: 'pass_turn' }),
    ).rejects.toThrow('Game state');
  });

  it('rejects action if user is not a participant', async () => {
    const outsider = '99999999-0000-0000-0000-000000000099';
    await expect(
      gameService.applyAction(ROOM_ID, outsider, { type: 'pass_turn' }),
    ).rejects.toThrow();
  });

  it('rejects invalid action shape (Zod validation)', async () => {
    await expect(
      gameService.applyAction(ROOM_ID, USER_A, { type: 'invalid_type' }),
    ).rejects.toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. REST endpoint tests
// ─────────────────────────────────────────────────────────────────────────────

describe('POST /api/rooms/:id/end', () => {
  let app: FastifyInstance;
  let db: ReturnType<typeof getTestPrisma>;
  let redis: ReturnType<typeof getTestRedis>;
  let roomId: string;

  beforeAll(async () => {
    app = await buildTestApp();
    db = getTestPrisma();
    redis = getTestRedis();
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
    await redis.quit();
  });

  beforeEach(async () => {
    await cleanDb(db);
    await cleanRooms(redis);
    await cleanGameState(redis);

    // Create two users
    await db.user.createMany({
      data: [
        { id: USER_A, nickname: 'PlayerA' },
        { id: USER_B, nickname: 'PlayerB' },
      ],
    });

    // Create room, join, start via API so all Redis state is correct
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA),
      body: { name: 'Test Room', format: 'STANDARD' },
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

  it('204 — host can end the game with a winner', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/end`,
      headers: authHeader(tokenA),
      body: { winnerId: USER_A, reason: 'declared' },
    });
    expect(res.statusCode).toBe(204);
  });

  it('204 — guest can also end the game', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/end`,
      headers: authHeader(tokenB),
      body: { reason: 'abandon' },
    });
    expect(res.statusCode).toBe(204);
  });

  it('204 — draw (no winnerId)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/end`,
      headers: authHeader(tokenA),
      body: { reason: 'declared' },
    });
    expect(res.statusCode).toBe(204);
  });

  it('404 — room not found', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms/bbbbbbbb-0000-0000-0000-000000000099/end',
      headers: authHeader(tokenA),
      body: { reason: 'declared' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('403 — outsider cannot end the game', async () => {
    const outsider = makeTestToken({
      sub: '99999999-0000-0000-0000-000000000099',
      email: 'out@test.com',
      role: 'authenticated',
    });
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/end`,
      headers: authHeader(outsider),
      body: { reason: 'declared' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('409 — cannot end a game that is not in progress', async () => {
    // End it once
    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/end`,
      headers: authHeader(tokenA),
      body: { reason: 'declared' },
    });
    // Try to end again
    const res = await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/end`,
      headers: authHeader(tokenA),
      body: { reason: 'declared' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('writes match_history records for both players', async () => {
    await app.inject({
      method: 'POST',
      url: `/api/rooms/${roomId}/end`,
      headers: authHeader(tokenA),
      body: { winnerId: USER_A, reason: 'declared' },
    });

    const records = await db.matchHistory.findMany({
      where: { roomId },
      orderBy: { playedAt: 'asc' },
    });

    expect(records).toHaveLength(2);
    const recA = records.find((r) => r.playerId === USER_A);
    const recB = records.find((r) => r.playerId === USER_B);
    expect(recA?.result).toBe('WIN');
    expect(recB?.result).toBe('LOSS');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. GET /api/rooms/:id/state — game state read-through
// ─────────────────────────────────────────────────────────────────────────────

describe('GameService — getState', () => {
  let gameService: GameService;
  let redis: ReturnType<typeof getTestRedis>;

  beforeAll(async () => {
    redis = getTestRedis();
    const db = getTestPrisma();
    gameService = new GameService(redis, db);
  });

  beforeEach(async () => {
    await cleanGameState(redis);
  });

  it('returns null when no game exists', async () => {
    const state = await gameService.getState('no-such-room');
    expect(state).toBeNull();
  });

  it('returns the game state after initialization', async () => {
    await gameService.initializeGame(ROOM_ID, [USER_A, USER_B]);
    const state = await gameService.getState(ROOM_ID);
    expect(state).not.toBeNull();
    expect(state?.roomId).toBe(ROOM_ID);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. GameService — endGame / abandonGame
// ─────────────────────────────────────────────────────────────────────────────

describe('GameService — endGame', () => {
  let gameService: GameService;
  let db: ReturnType<typeof getTestPrisma>;
  let redis: ReturnType<typeof getTestRedis>;
  let app: FastifyInstance;
  let roomId: string;

  beforeAll(async () => {
    redis = getTestRedis();
    db = getTestPrisma();
    gameService = new GameService(redis, db);
    app = await buildTestApp();
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
    await redis.quit();
  });

  beforeEach(async () => {
    await cleanDb(db);
    await cleanRooms(redis);
    await cleanGameState(redis);

    await db.user.createMany({
      data: [
        { id: USER_A, nickname: 'PlayerA' },
        { id: USER_B, nickname: 'PlayerB' },
      ],
    });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: authHeader(tokenA),
      body: { name: 'Test Room', format: 'STANDARD' },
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

  it('marks game state as finished in Redis', async () => {
    const stateBefore = await gameService.getState(roomId);
    expect(stateBefore?.status).toBe('active');

    await gameService.endGame(roomId, USER_A, { reason: 'declared' });

    const stateAfter = await gameService.getState(roomId);
    expect(stateAfter?.status).toBe('finished');
  });

  it('abandonGame is best-effort and does not throw on missing game', async () => {
    await expect(
      gameService.abandonGame('nonexistent-room', USER_A),
    ).resolves.toBeUndefined();
  });

  it('abandonGame ends the game when called on a live game', async () => {
    await gameService.abandonGame(roomId, USER_A);
    const state = await gameService.getState(roomId);
    expect(state?.status).toBe('finished');
  });
});
