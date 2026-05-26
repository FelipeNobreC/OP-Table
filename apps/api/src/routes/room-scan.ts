/**
 * POST /api/rooms/:id/scan
 *
 * Accepts a card crop from an authenticated player, forwards it to the Python
 * CV service, and returns the identified card (or an error for the frontend to
 * fall back to text search).
 *
 * The result is PRIVATE to the requesting player — it is NOT broadcast via
 * WebSocket to the opponent.
 *
 * Accepts:
 *   multipart/form-data    field name "file"
 *   application/json       body { "image_base64": "<base64>" }
 */
import type { FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import { prisma } from '../lib/prisma.js';
import { getRedisClient } from '../lib/redis.js';
import { RoomService } from '../services/room.service.js';
import { ScanService } from '../services/scan.service.js';
import { sendError, ForbiddenError, NotFoundError, ValidationError } from '../lib/errors.js';
import { roomScanParamsSchema } from '../schemas/scan.schema.js';
import { z } from 'zod';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const base64ScanBodySchema = z.object({
  image_base64: z.string().min(1, 'image_base64 is required'),
});

export default async function roomScanRoutes(app: FastifyInstance): Promise<void> {
  const redis = getRedisClient();
  const roomService = new RoomService(redis, prisma);
  const scanService = new ScanService(redis, prisma);

  // Register multipart support scoped to this plugin only
  await app.register(multipart, {
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  });

  // ── POST /api/rooms/:id/scan (multipart) ─────────────────────────────────
  app.post(
    '/api/rooms/:id/scan',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      try {
        const { id: roomId } = roomScanParamsSchema.parse(request.params);
        const userId = request.authUser.sub;

        // Verify the user is in the room
        const room = await roomService.getRoom(roomId);
        const player = room.players.find((p) => p.userId === userId);
        if (!player) {
          throw new ForbiddenError('You are not a participant in this room');
        }

        // Read image from multipart
        let imageBuffer: Buffer;
        const contentType = request.headers['content-type'] ?? '';

        if (contentType.includes('multipart/form-data')) {
          const data = await request.file();
          if (!data) throw new ValidationError('No image file uploaded');
          const chunks: Buffer[] = [];
          for await (const chunk of data.file) {
            chunks.push(chunk);
          }
          imageBuffer = Buffer.concat(chunks);
        } else {
          // JSON base64 body
          const body = base64ScanBodySchema.parse(request.body);
          try {
            imageBuffer = Buffer.from(body.image_base64, 'base64');
          } catch {
            throw new ValidationError('Invalid base64 encoding');
          }
        }

        if (imageBuffer.length === 0) {
          throw new ValidationError('Empty image');
        }

        const result = await scanService.scan(
          userId,
          imageBuffer,
          roomId,
          player.nickname,
        );

        return reply.send({ data: result });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  // ── POST /api/rooms/:id/scan/base64 (JSON alias) ──────────────────────────
  // Convenience alias for clients that cannot send multipart
  app.post(
    '/api/rooms/:id/scan/base64',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      try {
        const { id: roomId } = roomScanParamsSchema.parse(request.params);
        const userId = request.authUser.sub;

        const room = await roomService.getRoom(roomId);
        const player = room.players.find((p) => p.userId === userId);
        if (!player) {
          throw new ForbiddenError('You are not a participant in this room');
        }

        const body = base64ScanBodySchema.parse(request.body);
        let imageBuffer: Buffer;
        try {
          imageBuffer = Buffer.from(body.image_base64, 'base64');
        } catch {
          throw new ValidationError('Invalid base64 encoding');
        }

        if (imageBuffer.length === 0) {
          throw new ValidationError('Empty image');
        }

        const result = await scanService.scan(
          userId,
          imageBuffer,
          roomId,
          player.nickname,
        );

        return reply.send({ data: result });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );
}
