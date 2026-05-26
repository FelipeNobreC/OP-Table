import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { UserRepository } from '../repositories/user.repository.js';
import { ProfileService } from '../services/profile.service.js';
import { sendError } from '../lib/errors.js';
import {
  createProfileSchema,
  updateProfileSchema,
  profileParamsSchema,
  historyQuerySchema,
} from '../schemas/profile.schema.js';

export default async function profileRoutes(app: FastifyInstance): Promise<void> {
  const repo = new UserRepository(prisma);
  const service = new ProfileService(repo);

  // ── POST /api/profile ─────────────────────────────────────────────────────
  // Creates a profile on first login. Requires valid JWT.
  app.post(
    '/profile',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      try {
        const body = createProfileSchema.parse(request.body);
        const user = await service.createProfile(request.authUser.sub, body);
        return reply.status(201).send({ data: serializeUser(user) });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  // ── GET /api/profile/me ───────────────────────────────────────────────────
  app.get(
    '/profile/me',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      try {
        const user = await service.getMyProfile(request.authUser.sub);
        return reply.send({ data: serializeUser(user) });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  // ── PATCH /api/profile/me ─────────────────────────────────────────────────
  app.patch(
    '/profile/me',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      try {
        const body = updateProfileSchema.parse(request.body);
        const user = await service.updateMyProfile(request.authUser.sub, body);
        return reply.send({ data: serializeUser(user) });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  // ── GET /api/profile/me/history ───────────────────────────────────────────
  app.get(
    '/profile/me/history',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      try {
        const query = historyQuerySchema.parse(request.query);
        const result = await service.getMatchHistory(
          request.authUser.sub,
          query.limit,
          query.cursor,
        );

        return reply.send({
          data: result.items.map((m) => ({
            id: m.id,
            roomId: m.roomId,
            opponentId: m.opponentId,
            opponentNickname: m.opponent.nickname,
            result: m.result,
            deckId: m.deckId,
            durationSeconds: m.durationSeconds,
            playedAt: m.playedAt.toISOString(),
          })),
          meta: {
            cursor: result.nextCursor,
            hasMore: result.nextCursor !== null,
          },
        });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  // ── GET /api/profile/:nickname ────────────────────────────────────────────
  // Public endpoint — no authentication required.
  app.get('/profile/:nickname', async (request, reply) => {
    try {
      const params = profileParamsSchema.parse(request.params);
      const user = await service.getPublicProfile(params.nickname);
      return reply.send({ data: serializePublicUser(user) });
    } catch (err) {
      return sendError(reply, err);
    }
  });
}

// ─── Serialization helpers ────────────────────────────────────────────────────

function serializeUser(user: {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: user.id,
    nickname: user.nickname,
    avatarUrl: user.avatarUrl,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function serializePublicUser(user: {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  createdAt: Date;
}) {
  return {
    id: user.id,
    nickname: user.nickname,
    avatarUrl: user.avatarUrl,
    createdAt: user.createdAt.toISOString(),
  };
}
