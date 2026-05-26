import type { PrismaClient, Card, Prisma, CardColor, CardType, CardRarity } from '@prisma/client';

export interface CardFilters {
  name?: string | undefined;
  color?: CardColor | undefined;
  type?: CardType | undefined;
  setCode?: string | undefined;
  cost?: number | undefined;
  rarity?: CardRarity | undefined;
}

export interface CardPage {
  items: Card[];
  nextCursor: string | null;
}

export class CardRepository {
  constructor(private readonly db: PrismaClient) {}

  // ── Listing with filters + cursor pagination ────────────────────────────────

  async findMany(filters: CardFilters, limit: number, cursor?: string | undefined): Promise<CardPage> {
    const decodedCursor = cursor ? decodeCursor(cursor) : undefined;

    const where: Prisma.CardWhereInput = {};

    if (filters.name) {
      where.name = { contains: filters.name, mode: 'insensitive' };
    }
    if (filters.color) {
      where.color = { has: filters.color };
    }
    if (filters.type) {
      where.type = filters.type;
    }
    if (filters.setCode) {
      where.setCode = filters.setCode.toUpperCase();
    }
    if (filters.cost !== undefined) {
      where.cost = filters.cost;
    }
    if (filters.rarity) {
      where.rarity = filters.rarity;
    }
    if (decodedCursor) {
      where.cardNumber = { gt: decodedCursor };
    }

    const rows = await this.db.card.findMany({
      where,
      orderBy: [{ setCode: 'asc' }, { cardNumber: 'asc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const lastItem = items.at(-1);

    return {
      items,
      nextCursor: hasMore && lastItem ? encodeCursor(lastItem.cardNumber) : null,
    };
  }

  // ── Full-text search by name (uses pg_trgm index) ─────────────────────────

  async search(query: string, limit: number): Promise<Card[]> {
    // Raw SQL to leverage the pg_trgm GIN index.
    // We alias snake_case columns back to camelCase so the result is
    // compatible with the Prisma Card type.
    const rows = await this.db.$queryRaw<RawCard[]>`
      SELECT
        id,
        external_id       AS "externalId",
        name,
        set_code          AS "setCode",
        card_number       AS "cardNumber",
        color,
        type,
        cost,
        power,
        counter,
        rarity,
        effect_text       AS "effectText",
        image_url_local   AS "imageUrlLocal",
        image_hash        AS "imageHash",
        raw_json          AS "rawJson",
        synced_at         AS "syncedAt"
      FROM cards
      WHERE name ILIKE ${'%' + query + '%'}
         OR card_number ILIKE ${'%' + query + '%'}
      ORDER BY
        similarity(name, ${query}) DESC,
        name ASC
      LIMIT ${limit}
    `;
    return rows.map(rawToCard);
  }

  // ── Single card ────────────────────────────────────────────────────────────

  async findById(id: string): Promise<Card | null> {
    return this.db.card.findUnique({ where: { id } });
  }

  async findByExternalId(externalId: string): Promise<Card | null> {
    return this.db.card.findUnique({ where: { externalId } });
  }

  // ── Count ──────────────────────────────────────────────────────────────────

  async count(filters: CardFilters): Promise<number> {
    const where: Prisma.CardWhereInput = {};
    if (filters.name) where.name = { contains: filters.name, mode: 'insensitive' };
    if (filters.color) where.color = { has: filters.color };
    if (filters.type) where.type = filters.type;
    if (filters.setCode) where.setCode = filters.setCode.toUpperCase();
    if (filters.cost !== undefined) where.cost = filters.cost;
    if (filters.rarity) where.rarity = filters.rarity;
    return this.db.card.count({ where });
  }
}

// ─── Cursor helpers ───────────────────────────────────────────────────────────

function encodeCursor(cardNumber: string): string {
  return Buffer.from(cardNumber).toString('base64url');
}

function decodeCursor(cursor: string): string {
  return Buffer.from(cursor, 'base64url').toString('utf8');
}

// ─── Raw query result mapping ─────────────────────────────────────────────────

interface RawCard {
  id: string;
  externalId: string;
  name: string;
  setCode: string;
  cardNumber: string;
  color: string[];
  type: string;
  cost: number | null;
  power: number | null;
  counter: number | null;
  rarity: string;
  effectText: string | null;
  imageUrlLocal: string | null;
  imageHash: string | null;
  rawJson: unknown;
  syncedAt: Date | string;
}

function rawToCard(r: RawCard): Card {
  return {
    id: r.id,
    externalId: r.externalId,
    name: r.name,
    setCode: r.setCode,
    cardNumber: r.cardNumber,
    color: r.color as import('@prisma/client').CardColor[],
    type: r.type as import('@prisma/client').CardType,
    cost: r.cost,
    power: r.power,
    counter: r.counter,
    rarity: r.rarity as import('@prisma/client').CardRarity,
    effectText: r.effectText,
    imageUrlLocal: r.imageUrlLocal,
    imageHash: r.imageHash,
    rawJson: r.rawJson as import('@prisma/client').Prisma.JsonValue,
    syncedAt: r.syncedAt instanceof Date ? r.syncedAt : new Date(r.syncedAt),
  };
}
