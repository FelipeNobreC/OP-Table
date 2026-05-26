import fp from 'fastify-plugin';
import jwt from '@fastify/jwt';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { SupabaseJwtPayload } from '../types/fastify.js';

export default fp(async function registerAuth(app: FastifyInstance) {
  const secret = process.env['SUPABASE_JWT_SECRET'];
  if (!secret) {
    throw new Error('SUPABASE_JWT_SECRET environment variable is required');
  }

  await app.register(jwt, {
    secret,
    // Supabase JWTs use HS256
    sign: { algorithm: 'HS256' },
    verify: { algorithms: ['HS256'] },
  });

  /**
   * Decorate request with `authUser` so callers don't need to cast.
   * On unauthenticated requests this throws 401 before the handler runs.
   */
  app.decorate('authenticate', authenticate);
});

/**
 * Fastify preHandler hook — validates JWT and injects `request.authUser`.
 * Use as: `{ preHandler: [app.authenticate] }` on protected routes.
 */
async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  try {
    await request.jwtVerify();
    // `request.user` is now populated by @fastify/jwt
    request.authUser = request.user as SupabaseJwtPayload;
  } catch {
    return reply.status(401).send({
      error: { code: 'UNAUTHORIZED', message: 'Invalid or missing token' },
    });
  }
}

// Augment the FastifyInstance type to include the decorator
declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}
