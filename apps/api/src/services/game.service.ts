import type { PrismaClient } from '@prisma/client';
import type { Redis } from 'ioredis';
import { GameRepository } from '../repositories/game.repository.js';
import { RoomRepository } from '../repositories/room.repository.js';
import { applyAction } from '../lib/game-engine.js';
import { NotFoundError, ConflictError, ForbiddenError, ValidationError } from '../lib/errors.js';
import { type GameState, INITIAL_LIFE } from '../types/game.js';
import { gameActionSchema, type GameAction, type EndGameBody } from '../schemas/game.schema.js';

export class GameService {
  private readonly gameRepo: GameRepository;
  private readonly roomRepo: RoomRepository;

  constructor(
    redis: Redis,
    private readonly db: PrismaClient,
  ) {
    this.gameRepo = new GameRepository(redis);
    this.roomRepo = new RoomRepository(redis);
  }

  // ── Initialize ──────────────────────────────────────────────────────────────

  /**
   * Creates the initial game state for a room that just entered 'playing' status.
   * Called by the room route after RoomService.startGame() succeeds.
   */
  async initializeGame(
    roomId: string,
    playerIds: [string, string],
  ): Promise<GameState> {
    const now = new Date().toISOString();
    const state: GameState = {
      roomId,
      playerIds,
      status: 'active',
      turnPlayerId: playerIds[0], // host (offerer) goes first
      turnNumber: 1,
      lifeCounters: {
        [playerIds[0]]: INITIAL_LIFE,
        [playerIds[1]]: INITIAL_LIFE,
      },
      timer: null,
      log: [],
      startedAt: now,
      updatedAt: now,
    };
    await this.gameRepo.save(state);
    return state;
  }

  // ── Read ────────────────────────────────────────────────────────────────────

  async getState(roomId: string): Promise<GameState | null> {
    return this.gameRepo.get(roomId);
  }

  // ── Apply action ────────────────────────────────────────────────────────────

  /**
   * Validates and applies a client-submitted game action.
   * Returns the updated state on success; throws on validation/logic failure.
   */
  async applyAction(roomId: string, userId: string, rawAction: unknown): Promise<GameState> {
    // Zod-validate the action shape
    const parsed = gameActionSchema.safeParse(rawAction);
    if (!parsed.success) {
      throw new ValidationError('Invalid game action', {
        issues: parsed.error.issues,
      });
    }
    const action: GameAction = parsed.data;

    const state = await this.gameRepo.get(roomId);
    if (!state) throw new NotFoundError('Game state');
    if (state.status !== 'active') throw new ConflictError('Game is already finished');

    // Verify the user is a participant
    if (!state.playerIds.includes(userId)) {
      throw new ForbiddenError('You are not a participant in this game');
    }

    const { nextState, error } = applyAction(state, userId, action);
    if (error) throw new ConflictError(error);

    await this.gameRepo.save(nextState);
    return nextState;
  }

  // ── End game ────────────────────────────────────────────────────────────────

  /**
   * Ends the game:
   *  1. Marks game state as 'finished' in Redis
   *  2. Writes match_history records for both players in Postgres
   *  3. Marks the room as 'finished'
   *
   * Safe to call even if game state is missing (handles partial cleanup).
   */
  async endGame(
    roomId: string,
    requesterId: string,
    body: EndGameBody,
  ): Promise<void> {
    const room = await this.roomRepo.getRoom(roomId);
    if (!room) throw new NotFoundError('Room');

    const isParticipant = room.players.some((p) => p.userId === requesterId);
    if (!isParticipant) throw new ForbiddenError('You are not in this room');

    if (room.status !== 'playing') {
      throw new ConflictError('Game is not in progress');
    }

    const state = await this.gameRepo.get(roomId);
    const now = new Date();

    // ── Mark game state finished ──────────────────────────────────────────────
    if (state) {
      const finishedState: GameState = { ...state, status: 'finished', updatedAt: now.toISOString() };
      await this.gameRepo.save(finishedState);
    }

    // ── Mark room finished ────────────────────────────────────────────────────
    room.status = 'finished';
    room.lastActivity = now.toISOString();
    await this.roomRepo.saveRoom(room);

    // ── Write match_history ───────────────────────────────────────────────────
    const [playerA, playerB] = room.players;
    if (!playerA || !playerB) return; // edge-case: solo room never started properly

    const durationSeconds = state
      ? Math.round((now.getTime() - new Date(state.startedAt).getTime()) / 1000)
      : undefined;

    const { winnerId, reason } = body;

    // Determine per-player results
    const resultA = (() => {
      if (reason === 'abandon') return 'ABANDONED' as const;
      if (!winnerId) return 'DRAW' as const;
      return winnerId === playerA.userId ? 'WIN' as const : 'LOSS' as const;
    })();
    const resultB = (() => {
      if (reason === 'abandon') return 'ABANDONED' as const;
      if (!winnerId) return 'DRAW' as const;
      return winnerId === playerB.userId ? 'WIN' as const : 'LOSS' as const;
    })();

    // Verify both players exist in Postgres (profiles may not exist in edge cases)
    const [userA, userB] = await Promise.all([
      this.db.user.findUnique({ where: { id: playerA.userId }, select: { id: true } }),
      this.db.user.findUnique({ where: { id: playerB.userId }, select: { id: true } }),
    ]);
    if (!userA || !userB) return; // skip DB write if profiles are missing

    await this.db.$transaction([
      this.db.matchHistory.create({
        data: {
          roomId,
          playerId: playerA.userId,
          opponentId: playerB.userId,
          result: resultA,
          deckId: playerA.deckId ?? null,
          durationSeconds: durationSeconds ?? null,
          playedAt: now,
        },
      }),
      this.db.matchHistory.create({
        data: {
          roomId,
          playerId: playerB.userId,
          opponentId: playerA.userId,
          result: resultB,
          deckId: playerB.deckId ?? null,
          durationSeconds: durationSeconds ?? null,
          playedAt: now,
        },
      }),
    ]);
  }

  // ── Abandon (timeout) ───────────────────────────────────────────────────────

  /**
   * Called automatically when the reconnect timer expires for a disconnected player.
   * Wraps endGame with reason='abandon' and suppresses errors (best-effort).
   */
  async abandonGame(roomId: string, disconnectedUserId: string): Promise<void> {
    try {
      await this.endGame(roomId, disconnectedUserId, { reason: 'abandon' });
    } catch {
      // Game may have already ended or room may be gone — ignore
    }
  }
}
