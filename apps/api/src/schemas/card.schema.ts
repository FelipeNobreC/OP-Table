import { z } from 'zod';

export const cardColorEnum = z.enum(['RED', 'GREEN', 'BLUE', 'PURPLE', 'BLACK', 'YELLOW']);
export const cardTypeEnum = z.enum(['LEADER', 'CHARACTER', 'EVENT', 'STAGE']);
export const cardRarityEnum = z.enum([
  'COMMON', 'UNCOMMON', 'RARE', 'SUPER_RARE', 'SECRET_RARE', 'LEADER', 'PROMO',
]);

// ─── Query schemas ────────────────────────────────────────────────────────────

export const cardListQuerySchema = z.object({
  name: z.string().max(100).optional(),
  color: cardColorEnum.optional(),
  type: cardTypeEnum.optional(),
  set_code: z.string().max(10).optional(),
  cost: z.coerce.number().int().min(0).max(20).optional(),
  rarity: cardRarityEnum.optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const cardSearchQuerySchema = z.object({
  q: z.string().min(1).max(100),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

export const cardParamsSchema = z.object({
  id: z.string().uuid(),
});

// ─── Inferred types ───────────────────────────────────────────────────────────

export type CardListQuery = z.infer<typeof cardListQuerySchema>;
export type CardSearchQuery = z.infer<typeof cardSearchQuerySchema>;
