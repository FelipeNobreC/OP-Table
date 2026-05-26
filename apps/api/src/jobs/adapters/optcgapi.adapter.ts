/**
 * Supplementary adapter — optcgapi.com
 * Docs: https://www.optcgapi.com/documentation
 *
 * Used as a fallback/complement for HD images when apitcg.com is the primary.
 * Base URL: https://www.optcgapi.com/api/en
 *
 * Key endpoints:
 *   GET /cards?set=<code>
 *   GET /cards/<id>
 */

import { fetchJson } from '../../lib/http-client.js';
import type { CardApiAdapter, NormalisedCard, NormalisedSet } from './types.js';

const BASE_URL = 'https://www.optcgapi.com/api/en';

interface OptcgApiCard {
  id?: string;
  code?: string;         // e.g. "OP01-001"
  name?: string;
  set?: string;
  color?: string | string[];
  type?: string;
  cost?: number | null;
  power?: number | null;
  counter?: number | null;
  rarity?: string;
  effect?: string;
  image?: string;        // HD image URL — this is the main value of this API
  [key: string]: unknown;
}

type OptcgApiResponse = OptcgApiCard[] | { data?: OptcgApiCard[]; [key: string]: unknown };

export class OptcgApiAdapter implements CardApiAdapter {
  readonly name = 'optcgapi.com';

  /** optcgapi.com doesn't have a sets endpoint — return empty and rely on apitcg for sets */
  async fetchSets(): Promise<NormalisedSet[]> {
    return [];
  }

  async fetchCardsBySet(setCode: string): Promise<NormalisedCard[]> {
    try {
      const res = await fetchJson<OptcgApiResponse>(
        `${BASE_URL}/cards?set=${setCode}`,
      );
      const cards = Array.isArray(res) ? res : (res.data ?? []);
      return cards.map((c) => this.normalise(c, setCode));
    } catch (err) {
      console.error(`[optcgapi] fetchCardsBySet(${setCode}) failed:`, err);
      return [];
    }
  }

  private normalise(raw: OptcgApiCard, setCode: string): NormalisedCard {
    return {
      externalId: `optcgapi:${raw.code ?? raw.id ?? ''}`,
      name: String(raw.name ?? ''),
      setCode: (raw.set ?? setCode).toUpperCase(),
      cardNumber: String(raw.code ?? raw.id ?? ''),
      color: [],   // handled by primary adapter
      type: 'CHARACTER',
      cost: raw.cost ?? null,
      power: raw.power ?? null,
      counter: raw.counter ?? null,
      rarity: 'COMMON',
      effectText: typeof raw.effect === 'string' ? raw.effect : null,
      imageUrlExternal: typeof raw.image === 'string' ? raw.image : null,
      rawJson: raw as Record<string, unknown>,
    };
  }
}

/**
 * Merge HD image URLs from optcgapi into a map keyed by card number.
 * Used to enrich cards that came from apitcg with better images.
 */
export async function fetchHdImageMap(
  setCode: string,
): Promise<Map<string, string>> {
  const adapter = new OptcgApiAdapter();
  const cards = await adapter.fetchCardsBySet(setCode);
  const map = new Map<string, string>();
  for (const card of cards) {
    if (card.imageUrlExternal) {
      map.set(card.cardNumber, card.imageUrlExternal);
    }
  }
  return map;
}
