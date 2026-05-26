import type { FastifyReply } from 'fastify';
import { ZodError } from 'zod';

export interface AppErrorOptions {
  code: string;
  message: string;
  statusCode?: number;
  details?: Record<string, unknown> | undefined;
}

export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details: Record<string, unknown> | undefined;

  constructor({ code, message, statusCode = 400, details }: AppErrorOptions) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string) {
    super({ code: 'NOT_FOUND', message: `${resource} not found`, statusCode: 404 });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized') {
    super({ code: 'UNAUTHORIZED', message, statusCode: 401 });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden') {
    super({ code: 'FORBIDDEN', message, statusCode: 403 });
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super({ code: 'CONFLICT', message, statusCode: 409 });
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: Record<string, unknown> | undefined) {
    super({ code: 'VALIDATION_ERROR', message, statusCode: 422, details });
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = 'Too many requests — please slow down') {
    super({ code: 'RATE_LIMIT_EXCEEDED', message, statusCode: 429 });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = 'Service temporarily unavailable') {
    super({ code: 'SERVICE_UNAVAILABLE', message, statusCode: 503 });
  }
}

export function sendError(reply: FastifyReply, error: unknown): FastifyReply {
  if (error instanceof AppError) {
    const body: Record<string, unknown> = {
      error: {
        code: error.code,
        message: error.message,
      },
    };
    if (error.details !== undefined) {
      (body['error'] as Record<string, unknown>)['details'] = error.details;
    }
    return reply.status(error.statusCode).send(body);
  }

  if (error instanceof ZodError) {
    return reply.status(400).send({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request data',
        details: error.issues,
      },
    });
  }

  console.error('Unhandled error:', error);
  return reply.status(500).send({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}
