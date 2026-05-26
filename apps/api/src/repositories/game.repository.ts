import type { Redis } from 'ioredis';
import { RedisKeys } from '../lib/redis.js';
import type { GameState } from '../types/game.js';

const GAME_STATE_TTL_SECONDS = 24 * 60 * 60; // 24 h safety net

export class GameRepository {
  constructor(private readonly redis: Redis) {}

  async save(state: GameState): Promise<void> {
    await this.redis.set(
      RedisKeys.gameState(state.roomId),
      JSON.stringify(state),
      'EX',
      GAME_STATE_TTL_SECONDS,
    );
  }

  async get(roomId: string): Promise<GameState | null> {
    const raw = await this.redis.get(RedisKeys.gameState(roomId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as GameState;
    } catch {
      return null;
    }
  }

  async delete(roomId: string): Promise<void> {
    await this.redis.del(RedisKeys.gameState(roomId));
  }
}
