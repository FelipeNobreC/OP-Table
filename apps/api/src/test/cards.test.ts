import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { buildTestApp, getTestPrisma, cleanCards } from './helpers.js';

let app: FastifyInstance;
let db: PrismaClient;

// Seed a card set and cards for all tests
async function seedCards(db: PrismaClient): Promise<void> {
  await db.cardSet.upsert({
    where: { code: 'OP01' },
    update: {},
    create: { code: 'OP01', name: 'Romance Dawn' },
  });
  await db.cardSet.upsert({
    where: { code: 'OP02' },
    update: {},
    create: { code: 'OP02', name: 'Paramount War' },
  });

  const cards = [
    {
      externalId: 'test-op01-001',
      name: 'Monkey D. Luffy',
      setCode: 'OP01',
      cardNumber: 'OP01-001',
      color: ['RED' as const],
      type: 'LEADER' as const,
      cost: null,
      power: 5000,
      counter: null,
      rarity: 'LEADER' as const,
      effectText: 'Activate Main Once Per Turn',
      rawJson: {},
    },
    {
      externalId: 'test-op01-002',
      name: 'Roronoa Zoro',
      setCode: 'OP01',
      cardNumber: 'OP01-002',
      color: ['GREEN' as const],
      type: 'CHARACTER' as const,
      cost: 3,
      power: 4000,
      counter: 1000,
      rarity: 'RARE' as const,
      effectText: null,
      rawJson: {},
    },
    {
      externalId: 'test-op02-001',
      name: 'Portgas D. Ace',
      setCode: 'OP02',
      cardNumber: 'OP02-001',
      color: ['RED' as const],
      type: 'CHARACTER' as const,
      cost: 4,
      power: 5000,
      counter: null,
      rarity: 'SUPER_RARE' as const,
      effectText: 'Rush',
      rawJson: {},
    },
    {
      externalId: 'test-op01-003',
      name: 'Gum-Gum Pistol',
      setCode: 'OP01',
      cardNumber: 'OP01-003',
      color: ['RED' as const],
      type: 'EVENT' as const,
      cost: 1,
      power: null,
      counter: 2000,
      rarity: 'COMMON' as const,
      effectText: 'Give target character -4000 Power',
      rawJson: {},
    },
  ];

  for (const card of cards) {
    await db.card.upsert({
      where: { externalId: card.externalId },
      update: card,
      create: card,
    });
  }
}

beforeAll(async () => {
  app = await buildTestApp();
  db = getTestPrisma();
});

afterAll(async () => {
  await cleanCards(db);
  await db.$disconnect();
  await app.close();
});

beforeEach(async () => {
  await cleanCards(db);
  await seedCards(db);
});

// ─── GET /api/cards ───────────────────────────────────────────────────────────

describe('GET /api/cards', () => {
  it('returns all cards with default pagination', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/cards' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: unknown[]; meta: { hasMore: boolean } }>();
    expect(body.data).toHaveLength(4);
    expect(body.meta.hasMore).toBe(false);
  });

  it('filters by type', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/cards?type=LEADER' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ type: string }> }>();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.type).toBe('LEADER');
  });

  it('filters by color', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/cards?color=GREEN' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ name: string }> }>();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.name).toBe('Roronoa Zoro');
  });

  it('filters by set_code', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/cards?set_code=OP02' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ setCode: string }> }>();
    expect(body.data.every((c) => c.setCode === 'OP02')).toBe(true);
  });

  it('filters by cost', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/cards?cost=3' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ cost: number }> }>();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.cost).toBe(3);
  });

  it('filters by name (case-insensitive partial match)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/cards?name=luffy' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ name: string }> }>();
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data[0]?.name).toContain('Luffy');
  });

  it('paginates with limit', async () => {
    const page1 = await app.inject({ method: 'GET', url: '/api/cards?limit=2' });
    expect(page1.statusCode).toBe(200);
    const body1 = page1.json<{ data: unknown[]; meta: { cursor: string; hasMore: boolean } }>();
    expect(body1.data).toHaveLength(2);
    expect(body1.meta.hasMore).toBe(true);
    expect(body1.meta.cursor).toBeTruthy();

    const page2 = await app.inject({
      method: 'GET',
      url: `/api/cards?limit=2&cursor=${body1.meta.cursor}`,
    });
    expect(page2.statusCode).toBe(200);
    const body2 = page2.json<{ data: unknown[]; meta: { hasMore: boolean } }>();
    expect(body2.data).toHaveLength(2);
    expect(body2.meta.hasMore).toBe(false);
  });

  it('returns 400 for invalid limit', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/cards?limit=0' });
    expect(res.statusCode).toBe(400);
  });
});

// ─── GET /api/cards/search ────────────────────────────────────────────────────

describe('GET /api/cards/search', () => {
  it('returns cards matching query', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/cards/search?q=luffy',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ name: string }> }>();
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data[0]?.name.toLowerCase()).toContain('luffy');
  });

  it('returns empty array when no match', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/cards/search?q=xyznonexistent',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: unknown[] }>().data).toHaveLength(0);
  });

  it('requires q parameter', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/cards/search' });
    expect(res.statusCode).toBe(400);
  });

  it('matches by card number', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/cards/search?q=OP01-001',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ cardNumber: string }> }>();
    expect(body.data.some((c) => c.cardNumber === 'OP01-001')).toBe(true);
  });
});

// ─── GET /api/cards/:id ───────────────────────────────────────────────────────

describe('GET /api/cards/:id', () => {
  it('returns a card by id', async () => {
    const card = await db.card.findFirst({ where: { externalId: 'test-op01-001' } });
    expect(card).not.toBeNull();

    const res = await app.inject({ method: 'GET', url: `/api/cards/${card!.id}` });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { name: string; cardNumber: string } }>();
    expect(body.data.name).toBe('Monkey D. Luffy');
    expect(body.data.cardNumber).toBe('OP01-001');
  });

  it('returns 404 for non-existent id', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/cards/00000000-0000-0000-0000-000000000000',
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 400 for non-UUID id', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/cards/not-a-uuid' });
    expect(res.statusCode).toBe(400);
  });

  it('card response does not include rawJson', async () => {
    const card = await db.card.findFirst();
    const res = await app.inject({ method: 'GET', url: `/api/cards/${card!.id}` });
    const body = res.json<{ data: Record<string, unknown> }>();
    expect(body.data['rawJson']).toBeUndefined();
  });
});
