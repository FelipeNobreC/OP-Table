import { z } from 'zod';
import { sanitize } from '../lib/sanitize.js';

// ─── Reports ──────────────────────────────────────────────────────────────────

export const createReportBodySchema = z.object({
  reportedUserId: z.string().uuid(),
  roomId: z.string().uuid().optional(),
  reason: z.string().min(3).max(200).trim().transform(sanitize),
  details: z.string().max(1000).trim().transform(sanitize).optional(),
});

export type CreateReportBody = z.infer<typeof createReportBodySchema>;

// ─── Blocks ───────────────────────────────────────────────────────────────────

export const blockUserParamsSchema = z.object({
  id: z.string().uuid('User ID must be a UUID'),
});

export type BlockUserParams = z.infer<typeof blockUserParamsSchema>;

// ─── Kick ─────────────────────────────────────────────────────────────────────

export const kickBodySchema = z.object({
  userId: z.string().uuid('User ID to kick must be a UUID'),
});

export type KickBody = z.infer<typeof kickBodySchema>;

// ─── Shared param ─────────────────────────────────────────────────────────────

export const roomIdParamSchema = z.object({
  id: z.string().uuid(),
});
