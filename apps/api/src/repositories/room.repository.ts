import type { Redis } from 'ioredis';
import { RedisKeys } from '../lib/redis.js';
import type { Room } from '../types/room.js';

// TTL constants
const ROOM_TTL_SECONDS = 24 * 60 * 60;   // 24 h safety net
const USER_ROOM_TTL_SECONDS = 2 * 60 * 60; // 2 h

export class RoomRepository {
  constructor(private readonly redis: Redis) {}

  // ── Room CRUD ──────────────────────────────────────────────────────────────

  async saveRoom(room: Room): Promise<void> {
    const pipeline = this.redis.pipeline();
    // Store room as JSON string with safety TTL
    pipeline.set(RedisKeys.room(room.id), JSON.stringify(room), 'EX', ROOM_TTL_SECONDS);
    // Update sorted-set score to lastActivity epoch ms (for cleanup / ordering)
    pipeline.zadd(RedisKeys.publicRooms(), new Date(room.lastActivity).getTime(), room.id);
    await pipeline.exec();
  }

  async getRoom(id: string): Promise<Room | null> {
    const raw = await this.redis.get(RedisKeys.room(id));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Room;
    } catch {
      return null;
    }
  }

  async deleteRoom(id: string): Promise<void> {
    const pipeline = this.redis.pipeline();
    pipeline.del(RedisKeys.room(id));
    pipeline.zrem(RedisKeys.publicRooms(), id);
    await pipeline.exec();
  }

  // ── Listing ────────────────────────────────────────────────────────────────

  /** Returns all rooms from the sorted set, newest first. */
  async listPublicRooms(): Promise<Room[]> {
    // ZREVRANGE = highest score (most recent) first
    const ids = await this.redis.zrevrange(RedisKeys.publicRooms(), 0, -1);
    if (ids.length === 0) return [];

    // Batch-fetch with pipeline
    const pipeline = this.redis.pipeline();
    for (const id of ids) {
      pipeline.get(RedisKeys.room(id));
    }
    const results = await pipeline.exec();

    const rooms: Room[] = [];
    for (const result of results ?? []) {
      const [err, raw] = result as [Error | null, string | null];
      if (err || !raw) continue;
      try {
        rooms.push(JSON.parse(raw) as Room);
      } catch { /* skip corrupted entries */ }
    }
    return rooms;
  }

  // ── User ↔ Room mapping ────────────────────────────────────────────────────

  async setUserActiveRoom(userId: string, roomId: string): Promise<void> {
    await this.redis.set(
      RedisKeys.userActiveRoom(userId),
      roomId,
      'EX',
      USER_ROOM_TTL_SECONDS,
    );
  }

  async getUserActiveRoom(userId: string): Promise<string | null> {
    return this.redis.get(RedisKeys.userActiveRoom(userId));
  }

  async clearUserActiveRoom(userId: string): Promise<void> {
    await this.redis.del(RedisKeys.userActiveRoom(userId));
  }
}
