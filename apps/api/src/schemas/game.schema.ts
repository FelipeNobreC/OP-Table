import { z } from 'zod';
import type { GameState, GameLogEntry, GameTimer } from '../types/game.js';
import { MAX_LOG_ENTRIES } from '../types/game.js';

// Re-export core types + constants so game-engine.ts only needs this one import
export type { GameState, GameLogEntry, GameTimer };
export { MAX_LOG_ENTRIES };

// ─── Individual action schemas ────────────────────────────────────────────────

export const setLifeActionSchema = z.object({
  type: z.literal('set_life'),
  targetPlayerId: z.string().uuid(),
  value: z.number().int().min(0).max(999),
});

export const passTurnActionSchema = z.object({
  type: z.literal('pass_turn'),
});

export const addLogEntryActionSchema = z.object({
  type: z.literal('add_log_entry'),
  text: z.string().min(1).max(300).trim(),
});

export const startTimerActionSchema = z.object({
  type: z.literal('start_timer'),
  durationSeconds: z.number().int().min(10).max(600),
});

export const stopTimerActionSchema = z.object({
  type: z.literal('stop_timer'),
});

// ─── Discriminated union ──────────────────────────────────────────────────────

export const gameActionSchema = z.discriminatedUnion('type', [
  setLifeActionSchema,
  passTurnActionSchema,
  addLogEntryActionSchema,
  startTimerActionSchema,
  stopTimerActionSchema,
]);

export type GameAction = z.infer<typeof gameActionSchema>;

// ─── End-game schema ──────────────────────────────────────────────────────────

export const endGameBodySchema = z.object({
  /**
   * The player who won. Omit for a draw or abandon.
   * When provided by either player it records WIN/LOSS; when omitted both get DRAW or ABANDONED.
   */
  winnerId: z.string().uuid().optional(),
  reason: z.enum(['declared', 'abandon']).default('declared'),
});

export type EndGameBody = z.infer<typeof endGameBodySchema>;
