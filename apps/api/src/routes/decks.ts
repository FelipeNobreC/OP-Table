import type { FastifyInstance } from 'fastify';
import type { Card } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { DeckService } from '../services/deck.service.js';
import { sendError } from '../lib/errors.js';
import {
  createDeckBodySchema,
  updateDeckBodySchema,
  importDeckBodySchema,
  deckParamsSchema,
} from '../schemas/deck.schema.js';
import type { DeckWithCards } from '../repositories/deck.repository.js';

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
  };
}

function serializeDeck(deck: DeckWithCards) {
  return {
    id: deck.id,
    name: deck.name,
    ownerId: deck.ownerId,
    leaderCardId: deck.leaderCardId,
    format: deck.format,
    isPublic: deck.isPublic,
    createdAt: deck.createdAt.toISOString(),
    updatedAt: deck.updatedAt.toISOString(),
    cards: deck.cards.map((dc) => ({
      cardId: dc.cardId,
      quantity: dc.quantity,
      card: serializeCard(dc.card),
    })),
  };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

export default async function deckRoutes(app: FastifyInstance): Promise<void> {
  const service = new DeckService(prisma);

  // ── POST /api/decks — create ──────────────────────────────────────────────
  app.post('/decks', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const body = createDeckBodySchema.parse(request.body);
      const deck = await service.createDeck(request.authUser.sub, body);
      return reply.code(201).send({ data: serializeDeck(deck) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── GET /api/decks/me — list my decks ────────────────────────────────────
  // IMPORTANT: must be declared BEFORE /decks/:id
  app.get('/decks/me', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const decks = await service.listMyDecks(request.authUser.sub);
      return reply.send({ data: decks.map(serializeDeck) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── POST /api/decks/import — import from text ────────────────────────────
  // IMPORTANT: must be declared BEFORE /decks/:id
  app.post('/decks/import', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const body = importDeckBodySchema.parse(request.body);
      const deck = await service.importDeck(request.authUser.sub, body);
      return reply.code(201).send({ data: serializeDeck(deck) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── GET /api/decks/:id — get deck ────────────────────────────────────────
  app.get('/decks/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = deckParamsSchema.parse(request.params);
      const deck = await service.getDeck(request.authUser.sub, id);
      return reply.send({ data: serializeDeck(deck) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── PUT /api/decks/:id — full update ────────────────────────────────────
  app.put('/decks/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = deckParamsSchema.parse(request.params);
      const body = updateDeckBodySchema.parse(request.body);
      const deck = await service.updateDeck(request.authUser.sub, id, body);
      return reply.send({ data: serializeDeck(deck) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── DELETE /api/decks/:id ────────────────────────────────────────────────
  app.delete('/decks/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = deckParamsSchema.parse(request.params);
      await service.deleteDeck(request.authUser.sub, id);
      return reply.code(204).send();
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── POST /api/decks/:id/clone ────────────────────────────────────────────
  app.post('/decks/:id/clone', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = deckParamsSchema.parse(request.params);
      const deck = await service.cloneDeck(request.authUser.sub, id);
      return reply.code(201).send({ data: serializeDeck(deck) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── GET /api/decks/:id/export — export as text ───────────────────────────
  app.get('/decks/:id/export', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = deckParamsSchema.parse(request.params);
      const text = await service.exportDeck(request.authUser.sub, id);
      return reply.header('Content-Type', 'text/plain; charset=utf-8').send(text);
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── GET /api/decks/:id/stats ─────────────────────────────────────────────
  app.get('/decks/:id/stats', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = deckParamsSchema.parse(request.params);
      const stats = await service.getDeckStats(request.authUser.sub, id);
      return reply.send({ data: stats });
    } catch (err) {
      return sendError(reply, err);
    }
  });
}
