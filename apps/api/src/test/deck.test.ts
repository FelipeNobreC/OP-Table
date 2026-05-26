import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { buildTestApp, getTestPrisma, cleanCards, cleanDb, makeTestToken, authHeader } from './helpers.js';

// ─── Constants ────────────────────────────────────────────────────────────────

const USER_A_ID = '00000000-0000-0000-0000-000000000011';
const USER_B_ID = '00000000-0000-0000-0000-000000000022';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

let app: FastifyInstance;
let db: PrismaClient;

// Seeded card IDs — set by seedAll()
let leaderRedId: string;     // RED Leader OP01-001
let leaderGreenId: string;   // GREEN Leader OP02-001
let redCard1Id: string;      // RED char OP01-002
let redCard2Id: string;      // RED char OP01-003
let redCard3Id: string;      // RED char OP01-004
let redCard4Id: string;      // RED char OP01-005
let greenCardId: string;     // GREEN char OP02-002

async function seedAll(db: PrismaClient): Promise<void> {
  // Card sets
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

  // Users
  await db.user.upsert({
    where: { id: USER_A_ID },
    update: {},
    create: { id: USER_A_ID, nickname: 'user_a' },
  });
  await db.user.upsert({
    where: { id: USER_B_ID },
    update: {},
    create: { id: USER_B_ID, nickname: 'user_b' },
  });

  // Cards
  const leaderRed = await db.card.upsert({
    where: { externalId: 'seed-leader-red' },
    update: {},
    create: {
      externalId: 'seed-leader-red',
      name: 'Monkey D. Luffy',
      setCode: 'OP01',
      cardNumber: 'OP01-001',
      color: ['RED'],
      type: 'LEADER',
      cost: null,
      power: 5000,
      counter: null,
      rarity: 'LEADER',
      effectText: null,
      rawJson: {},
    },
  });

  const leaderGreen = await db.card.upsert({
    where: { externalId: 'seed-leader-green' },
    update: {},
    create: {
      externalId: 'seed-leader-green',
      name: 'Roronoa Zoro',
      setCode: 'OP02',
      cardNumber: 'OP02-001',
      color: ['GREEN'],
      type: 'LEADER',
      cost: null,
      power: 5000,
      counter: null,
      rarity: 'LEADER',
      effectText: null,
      rawJson: {},
    },
  });

  const rc1 = await db.card.upsert({
    where: { externalId: 'seed-red-char-1' },
    update: {},
    create: {
      externalId: 'seed-red-char-1',
      name: 'Nami',
      setCode: 'OP01',
      cardNumber: 'OP01-002',
      color: ['RED'],
      type: 'CHARACTER',
      cost: 2,
      power: 2000,
      counter: 1000,
      rarity: 'COMMON',
      effectText: null,
      rawJson: {},
    },
  });

  const rc2 = await db.card.upsert({
    where: { externalId: 'seed-red-char-2' },
    update: {},
    create: {
      externalId: 'seed-red-char-2',
      name: 'Usopp',
      setCode: 'OP01',
      cardNumber: 'OP01-003',
      color: ['RED'],
      type: 'CHARACTER',
      cost: 3,
      power: 3000,
      counter: 1000,
      rarity: 'COMMON',
      effectText: null,
      rawJson: {},
    },
  });

  const rc3 = await db.card.upsert({
    where: { externalId: 'seed-red-char-3' },
    update: {},
    create: {
      externalId: 'seed-red-char-3',
      name: 'Sanji',
      setCode: 'OP01',
      cardNumber: 'OP01-004',
      color: ['RED'],
      type: 'CHARACTER',
      cost: 4,
      power: 4000,
      counter: null,
      rarity: 'RARE',
      effectText: null,
      rawJson: {},
    },
  });

  const rc4 = await db.card.upsert({
    where: { externalId: 'seed-red-char-4' },
    update: {},
    create: {
      externalId: 'seed-red-char-4',
      name: 'Chopper',
      setCode: 'OP01',
      cardNumber: 'OP01-005',
      color: ['RED'],
      type: 'CHARACTER',
      cost: 1,
      power: 1000,
      counter: 2000,
      rarity: 'COMMON',
      effectText: null,
      rawJson: {},
    },
  });

  const gc = await db.card.upsert({
    where: { externalId: 'seed-green-char-1' },
    update: {},
    create: {
      externalId: 'seed-green-char-1',
      name: 'Zoro (char)',
      setCode: 'OP02',
      cardNumber: 'OP02-002',
      color: ['GREEN'],
      type: 'CHARACTER',
      cost: 3,
      power: 4000,
      counter: null,
      rarity: 'RARE',
      effectText: null,
      rawJson: {},
    },
  });

  leaderRedId = leaderRed.id;
  leaderGreenId = leaderGreen.id;
  redCard1Id = rc1.id;
  redCard2Id = rc2.id;
  redCard3Id = rc3.id;
  redCard4Id = rc4.id;
  greenCardId = gc.id;
}

/** Builds a valid 50-card main deck using only RED cards. */
function validRedDeckCards(): Array<{ cardId: string; quantity: number }> {
  // 4 copies of each of the 4 red cards = 16; we need 50
  // 4+4+4+4 = 16; pad with additional copies spread across cards
  // Let's use: rc1×4 + rc2×4 + rc3×4 + rc4×4 = 16, then rc1+rc2+rc3+rc4 more...
  // Simplest: use the pattern to reach exactly 50
  // rc1: 4, rc2: 4, rc3: 4, rc4: 4 = 16; then add 34 more but max 4 each?
  // We only have 4 red cards with max 4 each = 16 total. Not enough!
  // Solution: allow the test to create more cards, or relax the constraint in the helper.
  // Actually tests need a proper 50-card deck — we need more red cards.
  // With 4 cards × 4 copies = 16 max — not enough for 50.
  // We'll add more cards in the seed but for test helpers we allow partial amounts
  // and test the deck size validation separately.
  // For "valid" tests, we use the 4 cards with unequal distribution summing to 50:
  // This won't work with max 4 copies... we need more distinct card slots.
  // Solution: create 13 distinct red cards → 4×12 + 2×1 = 50
  // We do this via direct DB insertion in the test setup.

  return [
    { cardId: redCard1Id, quantity: 4 },
    { cardId: redCard2Id, quantity: 4 },
    { cardId: redCard3Id, quantity: 4 },
    { cardId: redCard4Id, quantity: 4 },
  ];
  // NOTE: this only has 16 cards — validation will fail for "valid deck" tests.
  // See buildValid50() below.
}

/**
 * Creates 13 unique RED CHARACTER cards in the DB and returns 50-card entries.
 * 12 cards × 4 copies = 48, plus 1 card × 2 copies = 50.
 */
async function buildValid50(
  db: PrismaClient,
  leaderId: string,
): Promise<Array<{ cardId: string; quantity: number }>> {
  const ids: string[] = [];
  for (let i = 1; i <= 13; i++) {
    const externalId = `valid50-red-${i}-${leaderId}`;
    const cardNumber = `OP01-${String(100 + i).padStart(3, '0')}`;  // OP01-101 … OP01-113
    const card = await db.card.upsert({
      where: { externalId },
      update: {},
      create: {
        externalId,
        name: `Test RED ${i}`,
        setCode: 'OP01',
        cardNumber,
        color: ['RED'],
        type: 'CHARACTER',
        cost: (i % 5) + 1,
        power: 2000,
        counter: i % 2 === 0 ? 1000 : null,
        rarity: 'COMMON',
        effectText: null,
        rawJson: {},
      },
    });
    ids.push(card.id);
  }

  // 12 × 4 + 1 × 2 = 50
  return [
    ...ids.slice(0, 12).map((id) => ({ cardId: id, quantity: 4 })),
    { cardId: ids[12]!, quantity: 2 },
  ];
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

beforeAll(async () => {
  app = await buildTestApp();
  db = getTestPrisma();
});

afterAll(async () => {
  await cleanCards(db);
  await cleanDb(db);
  await db.$disconnect();
  await app.close();
});

beforeEach(async () => {
  await cleanCards(db);
  await cleanDb(db);
  await seedAll(db);
});

// ─── Helper tokens ────────────────────────────────────────────────────────────

function tokenA() {
  return makeTestToken({ sub: USER_A_ID, email: 'a@test.com', role: 'authenticated' });
}
function tokenB() {
  return makeTestToken({ sub: USER_B_ID, email: 'b@test.com', role: 'authenticated' });
}

// ─── POST /api/decks ──────────────────────────────────────────────────────────

describe('POST /api/decks', () => {
  it('creates a valid deck and returns 201', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const res = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: {
        name: 'My Red Deck',
        leaderCardId: leaderRedId,
        format: 'STANDARD',
        isPublic: false,
        cards,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json<{ data: { id: string; name: string; cards: unknown[] } }>();
    expect(body.data.name).toBe('My Red Deck');
    expect(body.data.cards).toHaveLength(13);
  });

  it('rejects a deck with wrong total card count', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: {
        name: 'Short Deck',
        leaderCardId: leaderRedId,
        format: 'STANDARD',
        isPublic: false,
        cards: [{ cardId: redCard1Id, quantity: 4 }], // only 4
      },
    });
    expect(res.statusCode).toBe(422);
    const body = res.json<{ error: { code: string; details: { issues: Array<{ code: string }> } } }>();
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details.issues.some((i) => i.code === 'INVALID_DECK_SIZE')).toBe(true);
  });

  it('rejects a deck with too many copies of one card', async () => {
    const cards = await buildValid50(db, leaderRedId);
    // Force 5 copies of the first card by changing quantity
    const tampered = cards.map((c, idx) => (idx === 0 ? { ...c, quantity: 5 } : c));

    const res = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: {
        name: 'Overcopied Deck',
        leaderCardId: leaderRedId,
        cards: tampered,
      },
    });
    // Zod rejects quantity > 4 before hitting validation
    expect(res.statusCode).toBe(400);
  });

  it('rejects a deck with a colour-mismatched card', async () => {
    const cards = await buildValid50(db, leaderRedId);
    // Replace one red card with the GREEN card
    const withGreen = [...cards.slice(0, -1), { cardId: greenCardId, quantity: 2 }];

    const res = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: {
        name: 'Mixed Deck',
        leaderCardId: leaderRedId,
        cards: withGreen,
      },
    });
    expect(res.statusCode).toBe(422);
    const body = res.json<{ error: { details: { issues: Array<{ code: string }> } } }>();
    expect(body.error.details.issues.some((i) => i.code === 'COLOR_MISMATCH')).toBe(true);
  });

  it('rejects a non-LEADER card as leader', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const res = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: {
        name: 'Wrong Leader',
        leaderCardId: redCard1Id, // CHARACTER, not LEADER
        cards,
      },
    });
    expect(res.statusCode).toBe(422);
    const body = res.json<{ error: { details: { issues: Array<{ code: string }> } } }>();
    expect(body.error.details.issues.some((i) => i.code === 'INVALID_LEADER_TYPE')).toBe(true);
  });

  it('returns 401 without auth', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/decks',
      payload: { name: 'x', leaderCardId: leaderRedId, cards: [] },
    });
    expect(res.statusCode).toBe(401);
  });
});

// ─── GET /api/decks/me ────────────────────────────────────────────────────────

describe('GET /api/decks/me', () => {
  it('returns only decks owned by the user', async () => {
    const cards = await buildValid50(db, leaderRedId);
    // Create one deck for User A
    await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Deck A', leaderCardId: leaderRedId, cards },
    });
    // Create one deck for User B
    await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenB()),
      payload: { name: 'Deck B', leaderCardId: leaderRedId, cards },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/decks/me',
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ name: string }> }>();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.name).toBe('Deck A');
  });

  it('returns empty array when user has no decks', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/decks/me',
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: unknown[] }>().data).toHaveLength(0);
  });
});

// ─── GET /api/decks/:id ───────────────────────────────────────────────────────

describe('GET /api/decks/:id', () => {
  it('owner can fetch their private deck', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const created = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Private', leaderCardId: leaderRedId, isPublic: false, cards },
    });
    const deckId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'GET',
      url: `/api/decks/${deckId}`,
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: { name: string } }>().data.name).toBe('Private');
  });

  it('other user cannot fetch a private deck', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const created = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Private', leaderCardId: leaderRedId, isPublic: false, cards },
    });
    const deckId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'GET',
      url: `/api/decks/${deckId}`,
      headers: authHeader(tokenB()),
    });
    expect(res.statusCode).toBe(403);
  });

  it('any authenticated user can fetch a public deck', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const created = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Public', leaderCardId: leaderRedId, isPublic: true, cards },
    });
    const deckId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'GET',
      url: `/api/decks/${deckId}`,
      headers: authHeader(tokenB()),
    });
    expect(res.statusCode).toBe(200);
  });

  it('returns 404 for non-existent deck', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/decks/00000000-0000-0000-0000-000000000000',
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 400 for non-UUID id', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/decks/not-a-uuid',
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(400);
  });
});

// ─── PUT /api/decks/:id ───────────────────────────────────────────────────────

describe('PUT /api/decks/:id', () => {
  it('owner can update the deck', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const created = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Original', leaderCardId: leaderRedId, cards },
    });
    const deckId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'PUT',
      url: `/api/decks/${deckId}`,
      headers: authHeader(tokenA()),
      payload: { name: 'Updated', leaderCardId: leaderRedId, isPublic: true, cards },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { name: string; isPublic: boolean } }>();
    expect(body.data.name).toBe('Updated');
    expect(body.data.isPublic).toBe(true);
  });

  it('non-owner cannot update', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const created = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Original', leaderCardId: leaderRedId, cards },
    });
    const deckId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'PUT',
      url: `/api/decks/${deckId}`,
      headers: authHeader(tokenB()),
      payload: { name: 'Stolen', leaderCardId: leaderRedId, cards },
    });
    expect(res.statusCode).toBe(403);
  });
});

// ─── DELETE /api/decks/:id ────────────────────────────────────────────────────

describe('DELETE /api/decks/:id', () => {
  it('owner can delete their deck', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const created = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'ToDelete', leaderCardId: leaderRedId, cards },
    });
    const deckId = created.json<{ data: { id: string } }>().data.id;

    const del = await app.inject({
      method: 'DELETE',
      url: `/api/decks/${deckId}`,
      headers: authHeader(tokenA()),
    });
    expect(del.statusCode).toBe(204);

    const get = await app.inject({
      method: 'GET',
      url: `/api/decks/${deckId}`,
      headers: authHeader(tokenA()),
    });
    expect(get.statusCode).toBe(404);
  });

  it('non-owner cannot delete', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const created = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Mine', leaderCardId: leaderRedId, cards },
    });
    const deckId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/decks/${deckId}`,
      headers: authHeader(tokenB()),
    });
    expect(res.statusCode).toBe(403);
  });
});

// ─── POST /api/decks/:id/clone ────────────────────────────────────────────────

describe('POST /api/decks/:id/clone', () => {
  it('clones a public deck under the cloning user', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const original = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Original', leaderCardId: leaderRedId, isPublic: true, cards },
    });
    const deckId = original.json<{ data: { id: string } }>().data.id;

    const clone = await app.inject({
      method: 'POST',
      url: `/api/decks/${deckId}/clone`,
      headers: authHeader(tokenB()),
    });
    expect(clone.statusCode).toBe(201);
    const body = clone.json<{ data: { name: string; ownerId: string; isPublic: boolean } }>();
    expect(body.data.name).toBe('Original (copy)');
    expect(body.data.ownerId).toBe(USER_B_ID);
    expect(body.data.isPublic).toBe(false);
  });

  it('cannot clone a private deck of another user', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const original = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Private', leaderCardId: leaderRedId, isPublic: false, cards },
    });
    const deckId = original.json<{ data: { id: string } }>().data.id;

    const clone = await app.inject({
      method: 'POST',
      url: `/api/decks/${deckId}/clone`,
      headers: authHeader(tokenB()),
    });
    expect(clone.statusCode).toBe(403);
  });
});

// ─── POST /api/decks/import ───────────────────────────────────────────────────

describe('POST /api/decks/import', () => {
  it('imports a valid deck from text', async () => {
    // Seed enough RED cards to form a 50-card deck
    const deckCards = await buildValid50(db, leaderRedId);
    // Fetch the card numbers for those IDs
    const ids = deckCards.map((d) => d.cardId);
    const dbCards = await db.card.findMany({ where: { id: { in: ids } } });

    const lines: string[] = [`1x${(await db.card.findUnique({ where: { id: leaderRedId } }))!.cardNumber}`];
    for (const { cardId, quantity } of deckCards) {
      const c = dbCards.find((d) => d.id === cardId)!;
      lines.push(`${quantity}x${c.cardNumber}`);
    }
    const text = lines.join('\n');

    const res = await app.inject({
      method: 'POST',
      url: '/api/decks/import',
      headers: authHeader(tokenA()),
      payload: { name: 'Imported', text },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json<{ data: { name: string } }>().data.name).toBe('Imported');
  });

  it('returns 422 when text has no valid entries', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/decks/import',
      headers: authHeader(tokenA()),
      payload: { name: 'Bad', text: '### just comments\n// nothing here\n' },
    });
    expect(res.statusCode).toBe(422);
  });

  it('returns 422 when card number is unknown', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/decks/import',
      headers: authHeader(tokenA()),
      payload: { name: 'Unknown', text: '4xXX99-999\n4xXX99-998' },
    });
    expect(res.statusCode).toBe(422);
  });
});

// ─── GET /api/decks/:id/export ────────────────────────────────────────────────

describe('GET /api/decks/:id/export', () => {
  it('exports the deck as plain text containing card numbers', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const created = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Exportable', leaderCardId: leaderRedId, cards },
    });
    const deckId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'GET',
      url: `/api/decks/${deckId}/export`,
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    const text = res.body;
    expect(text).toContain('OP01-001'); // leader card number
    expect(text).toContain('x');         // quantity format
  });
});

// ─── GET /api/decks/:id/stats ─────────────────────────────────────────────────

describe('GET /api/decks/:id/stats', () => {
  it('returns cost curve, colour distribution and type counts', async () => {
    const cards = await buildValid50(db, leaderRedId);
    const created = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeader(tokenA()),
      payload: { name: 'Stats Deck', leaderCardId: leaderRedId, cards },
    });
    const deckId = created.json<{ data: { id: string } }>().data.id;

    const res = await app.inject({
      method: 'GET',
      url: `/api/decks/${deckId}/stats`,
      headers: authHeader(tokenA()),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      data: {
        totalCards: number;
        costCurve: Record<string, number>;
        colorDistribution: Record<string, number>;
        typeCounts: Record<string, number>;
      };
    }>();
    expect(body.data.totalCards).toBe(50);
    expect(body.data.colorDistribution['RED']).toBeGreaterThan(0);
    expect(body.data.typeCounts['CHARACTER']).toBeGreaterThan(0);
  });
});
