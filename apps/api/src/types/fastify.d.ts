import '@fastify/jwt';

// Supabase JWT payload shape
export interface SupabaseJwtPayload {
  sub: string;           // Supabase user UUID
  email?: string;
  role?: string;         // 'authenticated' | 'anon' | 'service_role'
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
  iat: number;
  exp: number;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: SupabaseJwtPayload;
    user: SupabaseJwtPayload;
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Authenticated user (populated by authHook). Only available on protected routes. */
    authUser: SupabaseJwtPayload;
  }
}
