import type { CardColor, CardType, CardRarity } from '@prisma/client';

/**
 * Normalised card data produced by any adapter.
 * This is the shape we persist in our database.
 */
export interface NormalisedCard {
  externalId: string;
  name: string;
  setCode: string;
  cardNumber: string;
  color: CardColor[];
  type: CardType;
  cost: number | null;
  power: number | null;
  counter: number | null;
  rarity: CardRarity;
  effectText: string | null;
  imageUrlExternal: string | null; // remote URL — will be downloaded & re-hosted
  rawJson: Record<string, unknown>;
}

export interface NormalisedSet {
  code: string;
  name: string;
  releaseDate: Date | null;
}

export interface CardApiAdapter {
  name: string;
  /**
   * Fetch all sets available in this API.
   */
  fetchSets(): Promise<NormalisedSet[]>;
  /**
   * Fetch all cards for a given set code.
   * Returns an empty array if the set is not found (fallback-safe).
   */
  fetchCardsBySet(setCode: string): Promise<NormalisedCard[]>;
  /**
   * Fetch ALL cards at once (if the API supports it).
   * Optional — falls back to iterating fetchCardsBySet for each set.
   */
  fetchAllCards?(): Promise<NormalisedCard[]>;
}
