import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { getRedisClient } from '../lib/redis.js';

export default async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (_request, reply) => {
    const checks: Record<string, 'ok' | 'error'> = {
      api: 'ok',
      database: 'ok',
      redis: 'ok',
    };

    // Check PostgreSQL
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      checks['database'] = 'error';
    }

    // Check Redis
    try {
      const redis = getRedisClient();
      await redis.ping();
    } catch {
      checks['redis'] = 'error';
    }

    const allHealthy = Object.values(checks).every((v) => v === 'ok');
    const statusCode = allHealthy ? 200 : 503;

    return reply.status(statusCode).send({
      status: allHealthy ? 'healthy' : 'degraded',
      timestamp: new Date().toISOString(),
      version: process.env['npm_package_version'] ?? '0.0.1',
      checks,
    });
  });
}
