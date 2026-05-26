import { z } from 'zod';

// ─── Shared validators ────────────────────────────────────────────────────────

const nicknameSchema = z
  .string()
  .min(3, 'Nickname must be at least 3 characters')
  .max(20, 'Nickname must be at most 20 characters')
  .regex(
    /^[a-zA-Z0-9_-]+$/,
    'Nickname may only contain letters, numbers, underscores and hyphens',
  );

const avatarUrlSchema = z
  .string()
  .url('Avatar URL must be a valid URL')
  .max(500)
  .nullable()
  .optional();

// ─── Request schemas ──────────────────────────────────────────────────────────

export const createProfileSchema = z.object({
  nickname: nicknameSchema,
  avatarUrl: avatarUrlSchema,
});

export const updateProfileSchema = z.object({
  nickname: nicknameSchema.optional(),
  avatarUrl: avatarUrlSchema,
});

export const profileParamsSchema = z.object({
  nickname: z.string().min(3).max(20),
});

export const historyQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

// ─── Response shapes ──────────────────────────────────────────────────────────

export const publicProfileSchema = z.object({
  id: z.string().uuid(),
  nickname: z.string(),
  avatarUrl: z.string().url().nullable(),
  createdAt: z.string().datetime(),
});

export const matchHistoryItemSchema = z.object({
  id: z.string().uuid(),
  roomId: z.string(),
  opponentId: z.string().uuid(),
  opponentNickname: z.string(),
  result: z.enum(['WIN', 'LOSS', 'DRAW', 'ABANDONED']),
  deckId: z.string().uuid().nullable(),
  durationSeconds: z.number().int().nullable(),
  playedAt: z.string().datetime(),
});

// ─── Inferred types ───────────────────────────────────────────────────────────

export type CreateProfileInput = z.infer<typeof createProfileSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
