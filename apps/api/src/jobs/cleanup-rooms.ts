// ─── Stale room cleanup job ───────────────────────────────────────────────────
//
// Removes rooms that have been idle (status=waiting) for longer than
// MAX_IDLE_MINUTES. Safe to run at any frequency — idempotent.
//
// Usage:
//   • One-shot: await cleanupStaleRooms(redis)
//   • Scheduled: setInterval(() => cleanupStaleRooms(redis).catch(console.error), INTERVAL_MS)

import type { Redis } from 'ioredis';
import { RedisKeys } from '../lib/redis.js';
import type { Room } from '../types/room.js';

export const DEFAULT_MAX_IDLE_MINUTES = 30;

/**
 * Deletes waiting rooms whose `lastActivity` is older than `maxIdleMinutes`.
 *
 * @returns Number of rooms deleted.
 */
export async function cleanupStaleRooms(
  redis: Redis,
  maxIdleMinutes = DEFAULT_MAX_IDLE_MINUTES,
): Promise<number> {
  const cutoffMs = Date.now() - maxIdleMinutes * 60 * 1000;

  // All room IDs with score (lastActivity timestamp) BELOW the cutoff
  const staleIds = await redis.zrangebyscore(RedisKeys.publicRooms(), 0, cutoffMs);
  if (staleIds.length === 0) return 0;

  let deleted = 0;

  for (const id of staleIds) {
    const raw = await redis.get(RedisKeys.room(id));

    if (!raw) {
      // Key expired or already deleted — just tidy the sorted set
      await redis.zrem(RedisKeys.publicRooms(), id);
      continue;
    }

    let room: Room;
    try {
      room = JSON.parse(raw) as Room;
    } catch {
      // Corrupted entry — remove it
      await redis.del(RedisKeys.room(id));
      await redis.zrem(RedisKeys.publicRooms(), id);
      continue;
    }

    if (room.status === 'waiting') {
      await redis.del(RedisKeys.room(id));
      await redis.zrem(RedisKeys.publicRooms(), id);
      deleted++;
    }
    // Rooms in status playing/finished are left untouched
  }

  return deleted;
}
