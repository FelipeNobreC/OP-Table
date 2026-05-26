import type { PrismaClient, Deck, DeckCard, Card, DeckFormat } from '@prisma/client';

// ─── Types ────────────────────────────────────────────────────────────────────

export type DeckWithCards = Deck & {
  cards: Array<DeckCard & { card: Card }>;
};

export interface CreateDeckData {
  ownerId: string;
  name: string;
  leaderCardId: string;
  format: DeckFormat;
  isPublic: boolean;
  /** Entries for the main deck only (not the Leader). */
  cards: Array<{ cardId: string; quantity: number }>;
}

// ─── Repository ───────────────────────────────────────────────────────────────

const WITH_CARDS = {
  cards: {
    include: { card: true },
    orderBy: { card: { cardNumber: 'asc' } },
  },
} as const;

export class DeckRepository {
  constructor(private readonly db: PrismaClient) {}

  async findById(id: string): Promise<DeckWithCards | null> {
    return this.db.deck.findUnique({ where: { id }, include: WITH_CARDS });
  }

  async findByOwner(ownerId: string): Promise<DeckWithCards[]> {
    return this.db.deck.findMany({
      where: { ownerId },
      include: WITH_CARDS,
      orderBy: { updatedAt: 'desc' },
    });
  }

  async create(data: CreateDeckData): Promise<DeckWithCards> {
    return this.db.deck.create({
      data: {
        ownerId: data.ownerId,
        name: data.name,
        leaderCardId: data.leaderCardId,
        format: data.format,
        isPublic: data.isPublic,
        cards: { create: data.cards },
      },
      include: WITH_CARDS,
    });
  }

  async update(
    id: string,
    data: Partial<Omit<CreateDeckData, 'ownerId'>>,
  ): Promise<DeckWithCards> {
    // Full card replacement inside a transaction to keep atomicity
    return this.db.$transaction(async (tx) => {
      if (data.cards !== undefined) {
        await tx.deckCard.deleteMany({ where: { deckId: id } });
      }

      return tx.deck.update({
        where: { id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.leaderCardId !== undefined ? { leaderCardId: data.leaderCardId } : {}),
          ...(data.format !== undefined ? { format: data.format } : {}),
          ...(data.isPublic !== undefined ? { isPublic: data.isPublic } : {}),
          ...(data.cards !== undefined ? { cards: { create: data.cards } } : {}),
        },
        include: WITH_CARDS,
      });
    });
  }

  async delete(id: string): Promise<void> {
    await this.db.deck.delete({ where: { id } });
  }
}
