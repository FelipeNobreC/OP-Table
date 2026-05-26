import { Redis } from 'ioredis';

let redisInstance: Redis | null = null;

export function getRedisClient(): Redis {
  if (redisInstance) return redisInstance;

  const url = process.env['REDIS_URL'] ?? 'redis://localhost:6379';

  redisInstance = new Redis(url, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    retryStrategy(times: number) {
      const delay = Math.min(times * 100, 3000);
      return delay;
    },
    reconnectOnError(err: Error) {
      return err.message.includes('READONLY');
    },
  });

  redisInstance.on('connect', () => {
    console.log('🔴 Redis connected');
  });

  redisInstance.on('error', (err: Error) => {
    console.error('🔴 Redis error:', err.message);
  });

  redisInstance.on('close', () => {
    console.warn('🔴 Redis connection closed');
  });

  return redisInstance;
}

export async function disconnectRedis(): Promise<void> {
  if (redisInstance) {
    await redisInstance.quit();
    redisInstance = null;
  }
}

// ─── Typed key helpers ────────────────────────────────────────────────────────

export const RedisKeys = {
  room: (roomId: string) => `room:${roomId}`,
  roomPlayers: (roomId: string) => `room:${roomId}:players`,
  gameState: (roomId: string) => `game:${roomId}:state`,
  gameLog: (roomId: string) => `game:${roomId}:log`,
  userActiveRoom: (userId: string) => `user:${userId}:active_room`,
  publicRooms: () => 'rooms:public',
} as const;
