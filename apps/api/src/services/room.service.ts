import type { PrismaClient } from '@prisma/client';
import type { Redis } from 'ioredis';
import { RoomRepository } from '../repositories/room.repository.js';
import { NotFoundError, ConflictError, ForbiddenError } from '../lib/errors.js';
import { ModerationService } from './moderation.service.js';
import type { Room, RoomPlayer } from '../types/room.js';
import type { CreateRoomBody, JoinRoomBody, ListRoomsQuery } from '../schemas/room.schema.js';

// ─── Cursor helpers ───────────────────────────────────────────────────────────

function encodeCursor(roomId: string): string {
  return Buffer.from(roomId).toString('base64url');
}

function decodeCursor(cursor: string): string {
  return Buffer.from(cursor, 'base64url').toString('utf8');
}

// ─── Service ──────────────────────────────────────────────────────────────────

export interface RoomPage {
  rooms: Room[];
  nextCursor: string | null;
}

export class RoomService {
  private readonly repo: RoomRepository;
  private readonly moderation: ModerationService;

  constructor(
    redis: Redis,
    private readonly db: PrismaClient,
  ) {
    this.repo = new RoomRepository(redis);
    this.moderation = new ModerationService(db);
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** Returns user nickname, throwing if profile not found. */
  private async getNickname(userId: string): Promise<string> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { nickname: true },
    });
    if (!user) {
      throw new NotFoundError(
        'User profile not found — please create your profile before using rooms',
      );
    }
    return user.nickname;
  }

  /**
   * Validates that the user does not already have an active room.
   * Clears stale keys automatically.
   */
  private async assertNoActiveRoom(userId: string): Promise<void> {
    const existingId = await this.repo.getUserActiveRoom(userId);
    if (!existingId) return;

    const existing = await this.repo.getRoom(existingId);
    if (!existing || existing.status === 'finished') {
      // Stale key — clean it up
      await this.repo.clearUserActiveRoom(userId);
      return;
    }

    throw new ConflictError('You already have an active room');
  }

  // ── Create ─────────────────────────────────────────────────────────────────

  async createRoom(userId: string, input: CreateRoomBody): Promise<Room> {
    await this.assertNoActiveRoom(userId);
    const nickname = await this.getNickname(userId);

    const room: Room = {
      id: crypto.randomUUID(),
      hostId: userId,
      name: input.name,
      format: input.format,
      status: 'waiting',
      createdAt: new Date().toISOString(),
      lastActivity: new Date().toISOString(),
      players: [{ userId, nickname, connected: false }],
    };

    await this.repo.saveRoom(room);
    await this.repo.setUserActiveRoom(userId, room.id);

    return room;
  }

  // ── List ───────────────────────────────────────────────────────────────────

  async listRooms(query: ListRoomsQuery): Promise<RoomPage> {
    let rooms = await this.repo.listPublicRooms();

    // Keep only rooms that are open (waiting + not full)
    rooms = rooms.filter((r) => r.status === 'waiting' && r.players.length < 2);

    if (query.format) {
      rooms = rooms.filter((r) => r.format === query.format);
    }

    // Cursor: index-based by room position in the (already sorted) list
    let startIdx = 0;
    if (query.cursor) {
      const targetId = decodeCursor(query.cursor);
      const pos = rooms.findIndex((r) => r.id === targetId);
      startIdx = pos >= 0 ? pos + 1 : 0;
    }

    const page = rooms.slice(startIdx, startIdx + query.limit);
    const hasMore = startIdx + query.limit < rooms.length;
    const lastItem = page.at(-1);

    return {
      rooms: page,
      nextCursor: hasMore && lastItem ? encodeCursor(lastItem.id) : null,
    };
  }

  // ── Get ────────────────────────────────────────────────────────────────────

  async getRoom(roomId: string): Promise<Room> {
    const room = await this.repo.getRoom(roomId);
    if (!room) throw new NotFoundError('Room');
    return room;
  }

  // ── Join ───────────────────────────────────────────────────────────────────

  async joinRoom(userId: string, roomId: string, input: JoinRoomBody): Promise<Room> {
    const room = await this.repo.getRoom(roomId);
    if (!room) throw new NotFoundError('Room');

    if (room.status !== 'waiting') {
      throw new ConflictError('Room is not accepting new players');
    }
    if (room.players.length >= 2) {
      throw new ConflictError('Room is full');
    }
    if (room.players.some((p) => p.userId === userId)) {
      throw new ConflictError('You are already in this room');
    }

    // Check if the user was kicked from this room
    if (room.kickedUserIds?.includes(userId)) {
      throw new ForbiddenError('You have been removed from this room');
    }

    // Check mutual block between joiner and room host
    if (await this.moderation.isBlocked(userId, room.hostId)) {
      throw new ForbiddenError('You cannot join this room');
    }

    // Check the user is not already in another active room
    const existingId = await this.repo.getUserActiveRoom(userId);
    if (existingId && existingId !== roomId) {
      const existing = await this.repo.getRoom(existingId);
      if (existing && existing.status !== 'finished') {
        throw new ConflictError('You are already in another room — leave it first');
      }
      await this.repo.clearUserActiveRoom(userId);
    }

    const nickname = await this.getNickname(userId);

    const player: RoomPlayer = {
      userId,
      nickname,
      ...(input.deckId !== undefined ? { deckId: input.deckId } : {}),
      connected: false,
    };

    room.players.push(player);
    room.lastActivity = new Date().toISOString();

    await this.repo.saveRoom(room);
    await this.repo.setUserActiveRoom(userId, roomId);

    return room;
  }

  // ── Leave ──────────────────────────────────────────────────────────────────

  async leaveRoom(
    userId: string,
    roomId: string,
  ): Promise<{ destroyed: boolean; room: Room | null }> {
    const room = await this.repo.getRoom(roomId);
    if (!room) throw new NotFoundError('Room');

    if (!room.players.some((p) => p.userId === userId)) {
      throw new ForbiddenError('You are not in this room');
    }

    await this.repo.clearUserActiveRoom(userId);

    // Host leaves while waiting → destroy the room for everyone
    if (room.hostId === userId && room.status === 'waiting') {
      for (const player of room.players) {
        if (player.userId !== userId) {
          await this.repo.clearUserActiveRoom(player.userId);
        }
      }
      await this.repo.deleteRoom(roomId);
      return { destroyed: true, room: null };
    }

    // Non-host player (or host after game started) leaves
    room.players = room.players.filter((p) => p.userId !== userId);
    room.lastActivity = new Date().toISOString();
    await this.repo.saveRoom(room);

    return { destroyed: false, room };
  }

  // ── Kick ──────────────────────────────────────────────────────────────────

  /**
   * Host removes a player from the room.
   * The kicked player is added to kickedUserIds and cannot rejoin.
   */
  async kickPlayer(
    hostId: string,
    roomId: string,
    targetUserId: string,
  ): Promise<Room> {
    const room = await this.repo.getRoom(roomId);
    if (!room) throw new NotFoundError('Room');
    if (room.hostId !== hostId) throw new ForbiddenError('Only the host can kick players');
    if (hostId === targetUserId) throw new ForbiddenError('You cannot kick yourself');

    const isInRoom = room.players.some((p) => p.userId === targetUserId);
    if (!isInRoom) throw new NotFoundError('Player not found in this room');

    // Remove from players list
    room.players = room.players.filter((p) => p.userId !== targetUserId);

    // Add to kicked list (initialise if absent)
    room.kickedUserIds = [...(room.kickedUserIds ?? []), targetUserId];
    room.lastActivity = new Date().toISOString();

    await this.repo.saveRoom(room);
    await this.repo.clearUserActiveRoom(targetUserId);

    return room;
  }

  // ── Start game ────────────────────────────────────────────────────────────

  /**
   * Transitions the room to 'playing' status.
   * Only the host can start; requires exactly 2 players.
   * Returns the updated room so the caller can broadcast game_started.
   */
  async startGame(userId: string, roomId: string): Promise<Room> {
    const room = await this.repo.getRoom(roomId);
    if (!room) throw new NotFoundError('Room');
    if (room.hostId !== userId) throw new ForbiddenError('Only the host can start the game');
    if (room.players.length < 2) throw new ConflictError('Need 2 players to start the game');
    if (room.status !== 'waiting') throw new ConflictError('Game has already started or is finished');

    room.status = 'playing';
    room.lastActivity = new Date().toISOString();
    await this.repo.saveRoom(room);

    return room;
  }

  // ── Connected status (called by WS handler) ────────────────────────────────

  async setPlayerConnected(
    userId: string,
    roomId: string,
    connected: boolean,
  ): Promise<Room | null> {
    const room = await this.repo.getRoom(roomId);
    if (!room) return null;

    const player = room.players.find((p) => p.userId === userId);
    if (!player) return null;

    player.connected = connected;
    room.lastActivity = new Date().toISOString();
    await this.repo.saveRoom(room);

    return room;
  }
}
