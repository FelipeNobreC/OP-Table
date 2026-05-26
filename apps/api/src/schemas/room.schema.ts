import { z } from 'zod';

export const createRoomBodySchema = z.object({
  name: z.string().min(1).max(60).trim(),
  format: z.enum(['STANDARD']).default('STANDARD'),
});

export const joinRoomBodySchema = z.object({
  deckId: z.string().uuid('deckId must be a UUID').optional(),
});

export const listRoomsQuerySchema = z.object({
  format: z.enum(['STANDARD']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().optional(),
});

export const roomParamsSchema = z.object({
  id: z.string().uuid('id must be a UUID'),
});

export type CreateRoomBody = z.infer<typeof createRoomBodySchema>;
export type JoinRoomBody = z.infer<typeof joinRoomBodySchema>;
export type ListRoomsQuery = z.infer<typeof listRoomsQuerySchema>;
