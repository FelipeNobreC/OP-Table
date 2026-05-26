import type { PrismaClient, Card } from '@prisma/client';
import { DeckRepository, type DeckWithCards } from '../repositories/deck.repository.js';
import { validateDeck, type DeckCardEntry } from '../lib/deck-validator.js';
import { NotFoundError, ForbiddenError, ValidationError } from '../lib/errors.js';
import type { CreateDeckBody, ImportDeckBody } from '../schemas/deck.schema.js';

// ─── Stats type ───────────────────────────────────────────────────────────────

export interface DeckStats {
  totalCards: number;
  /** Map from cost value (or "none") to total quantity of cards at that cost. */
  costCurve: Record<string, number>;
  /** Map from CardColor to total quantity of cards of that colour. */
  colorDistribution: Record<string, number>;
  /** Map from CardType to total quantity of cards of that type. */
  typeCounts: Record<string, number>;
}

// ─── Text import / export helpers ─────────────────────────────────────────────

/**
 * Parses community-format deck text into card-number / quantity pairs.
 *
 * Supported line formats:
 *   4xOP01-001
 *   4 OP01-001
 *   4x OP01-001
 *   OP01-001       (quantity = 1)
 *
 * Lines starting with '#' or '//' are treated as comments and ignored.
 */
export function parseDeckText(
  text: string,
): Array<{ cardNumber: string; quantity: number }> | null {
  const entries: Array<{ cardNumber: string; quantity: number }> = [];

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    // Optional quantity prefix (digits, then optional 'x' and/or space)
    const match = line.match(/^(?:(\d+)\s*x?\s*)?([A-Za-z][A-Za-z0-9]*-\d+)/);
    if (!match) continue;

    const quantity = match[1] !== undefined ? parseInt(match[1], 10) : 1;
    const cardNumber = match[2]!.toUpperCase();
    entries.push({ cardNumber, quantity });
  }

  return entries.length > 0 ? entries : null;
}

// ─── Service ──────────────────────────────────────────────────────────────────

export class DeckService {
  private readonly repo: DeckRepository;

  constructor(private readonly db: PrismaClient) {
    this.repo = new DeckRepository(db);
  }

  // ── Private helpers ─────────────────────────────────────────────────────

  /**
   * Fetches leader + main deck cards from the DB and validates the deck.
   * Throws ValidationError or NotFoundError on failure.
   */
  private async resolveAndValidate(
    leaderCardId: string,
    cards: Array<{ cardId: string; quantity: number }>,
    format: string,
  ): Promise<{ leader: Card; mainDeckCards: DeckCardEntry[] }> {
    const leader = await this.db.card.findUnique({ where: { id: leaderCardId } });
    if (!leader) throw new NotFoundError('Leader card');

    const cardIds = [...new Set(cards.map((c) => c.cardId))];
    const found = await this.db.card.findMany({ where: { id: { in: cardIds } } });
    const cardById = new Map(found.map((c) => [c.id, c]));

    const mainDeckCards: DeckCardEntry[] = [];
    for (const { cardId, quantity } of cards) {
      const card = cardById.get(cardId);
      if (!card) throw new NotFoundError(`Card ${cardId}`);
      mainDeckCards.push({ card, quantity });
    }

    const result = validateDeck(leader, mainDeckCards, format);
    if (!result.valid) {
      throw new ValidationError('Deck validation failed', {
        issues: result.issues,
      });
    }

    return { leader, mainDeckCards };
  }

  private assertOwner(deck: DeckWithCards, userId: string): void {
    if (deck.ownerId !== userId) throw new ForbiddenError('You do not own this deck');
  }

  private assertAccess(deck: DeckWithCards, userId: string): void {
    if (!deck.isPublic && deck.ownerId !== userId) {
      throw new ForbiddenError('This deck is private');
    }
  }

  // ── CRUD ────────────────────────────────────────────────────────────────

  async createDeck(userId: string, input: CreateDeckBody): Promise<DeckWithCards> {
    await this.resolveAndValidate(input.leaderCardId, input.cards, input.format);

    return this.repo.create({
      ownerId: userId,
      name: input.name,
      leaderCardId: input.leaderCardId,
      format: input.format,
      isPublic: input.isPublic,
      cards: input.cards,
    });
  }

  async listMyDecks(userId: string): Promise<DeckWithCards[]> {
    return this.repo.findByOwner(userId);
  }

  async getDeck(userId: string, deckId: string): Promise<DeckWithCards> {
    const deck = await this.repo.findById(deckId);
    if (!deck) throw new NotFoundError('Deck');
    this.assertAccess(deck, userId);
    return deck;
  }

  async updateDeck(
    userId: string,
    deckId: string,
    input: CreateDeckBody,
  ): Promise<DeckWithCards> {
    const existing = await this.repo.findById(deckId);
    if (!existing) throw new NotFoundError('Deck');
    this.assertOwner(existing, userId);

    await this.resolveAndValidate(input.leaderCardId, input.cards, input.format);

    return this.repo.update(deckId, {
      name: input.name,
      leaderCardId: input.leaderCardId,
      format: input.format,
      isPublic: input.isPublic,
      cards: input.cards,
    });
  }

  async deleteDeck(userId: string, deckId: string): Promise<void> {
    const deck = await this.repo.findById(deckId);
    if (!deck) throw new NotFoundError('Deck');
    this.assertOwner(deck, userId);
    await this.repo.delete(deckId);
  }

  // ── Clone ───────────────────────────────────────────────────────────────

  async cloneDeck(userId: string, deckId: string): Promise<DeckWithCards> {
    const source = await this.repo.findById(deckId);
    if (!source) throw new NotFoundError('Deck');
    this.assertAccess(source, userId);

    return this.repo.create({
      ownerId: userId,
      name: `${source.name} (copy)`,
      leaderCardId: source.leaderCardId,
      format: source.format,
      isPublic: false,
      cards: source.cards.map(({ cardId, quantity }) => ({ cardId, quantity })),
    });
  }

  // ── Import / Export ─────────────────────────────────────────────────────

  async importDeck(userId: string, input: ImportDeckBody): Promise<DeckWithCards> {
    const entries = parseDeckText(input.text);
    if (!entries || entries.length === 0) {
      throw new ValidationError(
        'Could not parse deck text — no valid card entries found. ' +
          'Expected lines like "4xOP01-001" or "4 OP01-001".',
      );
    }

    // Resolve all card numbers
    const cardNumbers = [...new Set(entries.map((e) => e.cardNumber))];
    const found = await this.db.card.findMany({
      where: { cardNumber: { in: cardNumbers } },
    });
    const cardByNumber = new Map(found.map((c) => [c.cardNumber, c]));

    const missing = cardNumbers.filter((cn) => !cardByNumber.has(cn));
    if (missing.length > 0) {
      throw new ValidationError(`Unknown card number(s): ${missing.join(', ')}`);
    }

    // Separate leader from main deck
    let leaderCard: Card | undefined;
    const mainCards: Array<{ cardId: string; quantity: number }> = [];

    for (const { cardNumber, quantity } of entries) {
      const card = cardByNumber.get(cardNumber)!;
      if (card.type === 'LEADER') {
        if (leaderCard !== undefined) {
          throw new ValidationError(
            'Import text contains more than one LEADER card — exactly one is required',
          );
        }
        leaderCard = card;
        // Leader is NOT added to the main deck entries
      } else {
        mainCards.push({ cardId: card.id, quantity });
      }
    }

    if (!leaderCard) {
      throw new ValidationError(
        'Import text must contain exactly one LEADER card',
      );
    }

    const mainDeckCards: DeckCardEntry[] = mainCards.map(({ cardId, quantity }) => ({
      card: found.find((c) => c.id === cardId)!,
      quantity,
    }));

    const result = validateDeck(leaderCard, mainDeckCards, input.format);
    if (!result.valid) {
      throw new ValidationError('Deck validation failed', { issues: result.issues });
    }

    return this.repo.create({
      ownerId: userId,
      name: input.name,
      leaderCardId: leaderCard.id,
      format: input.format,
      isPublic: input.isPublic,
      cards: mainCards,
    });
  }

  async exportDeck(userId: string, deckId: string): Promise<string> {
    const deck = await this.getDeck(userId, deckId);

    // Leader card might not be in deck.cards (it's stored separately as leaderCardId)
    const leaderCard =
      (await this.db.card.findUnique({ where: { id: deck.leaderCardId } })) ?? null;
    if (!leaderCard) throw new NotFoundError('Leader card');

    const lines: string[] = [
      `# ${deck.name}`,
      `# Format: ${deck.format}`,
      ``,
      `1x${leaderCard.cardNumber}`,
      ``,
    ];

    for (const { card, quantity } of deck.cards) {
      lines.push(`${quantity}x${card.cardNumber}`);
    }

    return lines.join('\n');
  }

  // ── Stats ───────────────────────────────────────────────────────────────

  async getDeckStats(userId: string, deckId: string): Promise<DeckStats> {
    const deck = await this.getDeck(userId, deckId);

    let totalCards = 0;
    const costCurve: Record<string, number> = {};
    const colorDistribution: Record<string, number> = {};
    const typeCounts: Record<string, number> = {};

    for (const { card, quantity } of deck.cards) {
      totalCards += quantity;

      // Cost curve
      const costKey = card.cost !== null ? String(card.cost) : 'none';
      costCurve[costKey] = (costCurve[costKey] ?? 0) + quantity;

      // Colour distribution
      for (const color of card.color) {
        colorDistribution[color] = (colorDistribution[color] ?? 0) + quantity;
      }

      // Type counts
      typeCounts[card.type] = (typeCounts[card.type] ?? 0) + quantity;
    }

    return { totalCards, costCurve, colorDistribution, typeCounts };
  }
}
