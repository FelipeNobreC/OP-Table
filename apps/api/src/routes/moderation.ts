import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { sendError } from '../lib/errors.js';
import { ModerationService } from '../services/moderation.service.js';
import {
  createReportBodySchema,
  blockUserParamsSchema,
} from '../schemas/moderation.schema.js';

// ─── Plugin ───────────────────────────────────────────────────────────────────

export default async function moderationRoutes(app: FastifyInstance): Promise<void> {
  const service = new ModerationService(prisma);

  // ── POST /api/reports — submit a report ───────────────────────────────────
  app.post('/api/reports', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const body = createReportBodySchema.parse(request.body);
      const result = await service.createReport(request.authUser.sub, body);
      return reply.code(201).send({ data: result });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── POST /api/users/:id/block — block a user ──────────────────────────────
  app.post('/api/users/:id/block', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = blockUserParamsSchema.parse(request.params);
      await service.blockUser(request.authUser.sub, id);
      return reply.code(204).send();
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── DELETE /api/users/:id/block — unblock a user ─────────────────────────
  app.delete(
    '/api/users/:id/block',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      try {
        const { id } = blockUserParamsSchema.parse(request.params);
        await service.unblockUser(request.authUser.sub, id);
        return reply.code(204).send();
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  // ── GET /api/users/me/blocks — list blocked users ─────────────────────────
  app.get('/api/users/me/blocks', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const blocks = await service.listBlocks(request.authUser.sub);
      return reply.send({ data: blocks });
    } catch (err) {
      return sendError(reply, err);
    }
  });
}
