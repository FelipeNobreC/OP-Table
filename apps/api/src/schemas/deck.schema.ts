import { z } from 'zod';

// ─── Shared sub-schemas ───────────────────────────────────────────────────────

export const deckCardInputSchema = z.object({
  cardId: z.string().uuid('cardId must be a UUID'),
  quantity: z.number().int().min(1).max(4),
});

// ─── Request body schemas ─────────────────────────────────────────────────────

export const createDeckBodySchema = z.object({
  name: z.string().min(1).max(60).trim(),
  leaderCardId: z.string().uuid('leaderCardId must be a UUID'),
  format: z.enum(['STANDARD']).default('STANDARD'),
  isPublic: z.boolean().default(false),
  /** Array of card entries for the MAIN deck (do NOT include the Leader here). */
  cards: z.array(deckCardInputSchema).min(1).max(200),
});

/** Full replacement — same shape as create. */
export const updateDeckBodySchema = createDeckBodySchema;

export const importDeckBodySchema = z.object({
  name: z.string().min(1).max(60).trim(),
  format: z.enum(['STANDARD']).default('STANDARD'),
  isPublic: z.boolean().default(false),
  /**
   * Text in the standard community format.
   * Examples:
   *   1xOP01-001          ← Leader
   *   4xOP01-002
   *   3 OP01-003
   *   OP01-004            ← quantity defaults to 1
   */
  text: z.string().min(1).max(10_000),
});

// ─── URL params ───────────────────────────────────────────────────────────────

export const deckParamsSchema = z.object({
  id: z.string().uuid('id must be a UUID'),
});

// ─── Inferred types ───────────────────────────────────────────────────────────

export type CreateDeckBody = z.infer<typeof createDeckBodySchema>;
export type ImportDeckBody = z.infer<typeof importDeckBodySchema>;
