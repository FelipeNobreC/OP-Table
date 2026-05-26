import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { CardRepository } from '../repositories/card.repository.js';
import { sendError, NotFoundError } from '../lib/errors.js';
import {
  cardListQuerySchema,
  cardSearchQuerySchema,
  cardParamsSchema,
} from '../schemas/card.schema.js';
import type { Card } from '@prisma/client';

export default async function cardRoutes(app: FastifyInstance): Promise<void> {
  const repo = new CardRepository(prisma);

  // ── GET /api/cards ────────────────────────────────────────────────────────
  // List cards with filters and cursor-based pagination.
  // Results always come from OUR database — never from external APIs.
  app.get('/cards', async (request, reply) => {
    try {
      const query = cardListQuerySchema.parse(request.query);

      const page = await repo.findMany(
        {
          name: query.name,
          color: query.color,
          type: query.type,
          setCode: query.set_code,
          cost: query.cost,
          rarity: query.rarity,
        },
        query.limit,
        query.cursor,
      );

      return reply.send({
        data: page.items.map(serializeCard),
        meta: {
          cursor: page.nextCursor,
          hasMore: page.nextCursor !== null,
        },
      });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── GET /api/cards/search ─────────────────────────────────────────────────
  // Fast full-text search by name. Uses pg_trgm GIN index.
  // This is the fallback endpoint when the scanner returns low confidence.
  // IMPORTANT: This route must be declared BEFORE /api/cards/:id to avoid
  // the router matching "search" as a UUID parameter.
  app.get('/cards/search', async (request, reply) => {
    try {
      const query = cardSearchQuerySchema.parse(request.query);
      const cards = await repo.search(query.q, query.limit);
      return reply.send({ data: cards.map(serializeCard) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── GET /api/cards/:id ────────────────────────────────────────────────────
  app.get('/cards/:id', async (request, reply) => {
    try {
      const params = cardParamsSchema.parse(request.params);
      const card = await repo.findById(params.id);
      if (!card) throw new NotFoundError('Card');
      return reply.send({ data: serializeCard(card) });
    } catch (err) {
      return sendError(reply, err);
    }
  });
}

// ─── Serialization ────────────────────────────────────────────────────────────

function serializeCard(card: Card) {
  return {
    id: card.id,
    externalId: card.externalId,
    name: card.name,
    setCode: card.setCode,
    cardNumber: card.cardNumber,
    color: card.color,
    type: card.type,
    cost: card.cost,
    power: card.power,
    counter: card.counter,
    rarity: card.rarity,
    effectText: card.effectText,
    imageUrl: card.imageUrlLocal,
    syncedAt: card.syncedAt.toISOString(),
  };
}
