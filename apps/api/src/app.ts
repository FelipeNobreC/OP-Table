import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { getRedisClient } from './lib/redis.js';
import healthRoutes from './routes/health.js';
import authPlugin from './plugins/auth.js';
import profileRoutes from './routes/profile.js';
import cardRoutes from './routes/cards.js';
import deckRoutes from './routes/decks.js';
import roomRoutes from './routes/rooms.js';
import roomScanRoutes from './routes/room-scan.js';
import moderationRoutes from './routes/moderation.js';
import rtcRoutes from './routes/rtc.js';
import { cleanupStaleRooms } from './jobs/cleanup-rooms.js';

export async function buildApp() {
  const isDev = process.env['NODE_ENV'] === 'development';
  const app = Fastify({
    logger: isDev
      ? {
          level: process.env['LOG_LEVEL'] ?? 'info',
          transport: { target: 'pino-pretty', options: { colorize: true } },
        }
      : {
          level: process.env['LOG_LEVEL'] ?? 'info',
        },
    trustProxy: true,
  });

  // ─── Security plugins ────────────────────────────────────────────────────
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        connectSrc: ["'self'", 'wss:', 'ws:'],
      },
    },
  });

  await app.register(cors, {
    origin: process.env['ALLOWED_ORIGINS']?.split(',') ?? ['http://localhost:3000'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: true,
  });

  // Rate limiting is disabled in test mode to prevent accumulated request counts
  // across test files from triggering the limit on a shared Redis instance.
  if (process.env['NODE_ENV'] !== 'test') {
    await app.register(rateLimit, {
      global: true,
      max: 100,
      timeWindow: '1 minute',
      redis: getRedisClient(),
      keyGenerator: (request) =>
        request.headers['x-forwarded-for']?.toString() ?? request.ip,
      errorResponseBuilder: (_request, context) => ({
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Rate limit exceeded, retry in ${context.after}`,
        },
      }),
    });
  }

  // ─── WebSocket plugin ────────────────────────────────────────────────────
  await app.register(import('./plugins/websocket.js'));

  // ─── Auth plugin (JWT validation) ────────────────────────────────────────
  await app.register(authPlugin);

  // ─── Routes ──────────────────────────────────────────────────────────────
  await app.register(healthRoutes);

  await app.register(
    async (v1) => {
      await v1.get('/ping', async () => ({ pong: true }));

      // Step 2 — Profile & auth
      await v1.register(profileRoutes);

      // Step 3 — Cards
      await v1.register(cardRoutes);

      // Step 4 — Decks
      await v1.register(deckRoutes);

      // Step 6 — WebRTC ICE servers
      await v1.register(rtcRoutes);
      // (Step 5 rooms are registered at root level below — include /ws/ routes)
    },
    { prefix: '/api' },
  );

  // ─── Error handler ───────────────────────────────────────────────────────
  app.setErrorHandler((error, _request, reply) => {
    if (error.validation) {
      return reply.status(422).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request data',
          details: error.validation,
        },
      });
    }

    if (error.statusCode) {
      return reply.status(error.statusCode).send({
        error: {
          code: 'HTTP_ERROR',
          message: error.message,
        },
      });
    }

    app.log.error(error);
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    });
  });

  // ─── Step 5 — Rooms (REST /api/rooms/* + WebSocket /ws/rooms/*) ─────────────
  await app.register(roomRoutes);

  // ─── Step 9 — Scan endpoint (multipart, scoped plugin) ───────────────────
  await app.register(roomScanRoutes);

  // ─── Step 10 — Moderation (reports, blocks) ──────────────────────────────
  await app.register(moderationRoutes);

  // ─── Stale room cleanup (every 5 min in non-test environments) ──────────────
  if (process.env['NODE_ENV'] !== 'test') {
    const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
    setInterval(() => {
      cleanupStaleRooms(getRedisClient()).catch(console.error);
    }, CLEANUP_INTERVAL_MS);
  }

  app.setNotFoundHandler((_request, reply) => {
    return reply.status(404).send({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
  });

  return app;
}
