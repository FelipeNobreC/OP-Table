/**
 * Primary adapter — apitcg.com
 * Docs: https://docs.apitcg.com/
 *
 * Base URL: https://api.apitcg.com/api/v2/optcg
 * Key endpoints:
 *   GET /sets                          → list of sets
 *   GET /cards?set=<code>&limit=500    → cards per set
 *   GET /cards?limit=500&page=<n>      → paginated full catalogue
 */

import { fetchJson } from '../../lib/http-client.js';
import type { CardApiAdapter, NormalisedCard, NormalisedSet } from './types.js';
import type { CardColor, CardType, CardRarity } from '@prisma/client';

const BASE_URL = 'https://api.apitcg.com/api/v2/optcg';

// ─── Raw API shapes (best-effort; adjust if the API changes) ─────────────────

interface ApiSet {
  id: string;
  name: string;
  releaseDate?: string | null;
  [key: string]: unknown;
}

interface ApiCard {
  id: string;
  name: string;
  set?: string | { id?: string; code?: string } | null;
  code?: string;           // e.g. "OP01-001"
  number?: string;
  color?: string | string[] | null;
  type?: string | null;    // "Leader" | "Character" | "Event" | "Stage"
  cost?: number | string | null;
  power?: number | string | null;
  counter?: number | string | null;
  rarity?: string | null;
  effect?: string | null;
  image?: string | null;
  images?: { small?: string; large?: string } | null;
  [key: string]: unknown;
}

interface ApiListResponse<T> {
  data?: T[];
  cards?: T[];
  results?: T[];
  items?: T[];
  total?: number;
  page?: number;
  limit?: number;
  [key: string]: unknown;
}

export class ApiTcgAdapter implements CardApiAdapter {
  readonly name = 'apitcg.com';

  async fetchSets(): Promise<NormalisedSet[]> {
    try {
      const res = await fetchJson<ApiListResponse<ApiSet> | ApiSet[]>(`${BASE_URL}/sets`);
      const sets = Array.isArray(res) ? res : (res.data ?? res.results ?? res.items ?? []);
      return sets.map(normaliseSet);
    } catch (err) {
      console.error('[apitcg] fetchSets failed:', err);
      return [];
    }
  }

  async fetchCardsBySet(setCode: string): Promise<NormalisedCard[]> {
    try {
      const cards = await this.paginatedFetch(`${BASE_URL}/cards?set=${setCode}`);
      return cards.map((c) => normaliseCard(c, setCode));
    } catch (err) {
      console.error(`[apitcg] fetchCardsBySet(${setCode}) failed:`, err);
      return [];
    }
  }

  async fetchAllCards(): Promise<NormalisedCard[]> {
    try {
      const cards = await this.paginatedFetch(`${BASE_URL}/cards`);
      return cards.map((c) => normaliseCard(c));
    } catch (err) {
      console.error('[apitcg] fetchAllCards failed:', err);
      return [];
    }
  }

  // ── Pagination helper ───────────────────────────────────────────────────────

  private async paginatedFetch(baseUrl: string, pageSize = 500): Promise<ApiCard[]> {
    const all: ApiCard[] = [];
    let page = 1;

    while (true) {
      const sep = baseUrl.includes('?') ? '&' : '?';
      const url = `${baseUrl}${sep}limit=${pageSize}&page=${page}`;
      const res = await fetchJson<ApiListResponse<ApiCard> | ApiCard[]>(url);

      const batch = Array.isArray(res)
        ? res
        : (res.data ?? res.cards ?? res.results ?? res.items ?? []);

      all.push(...batch);

      // Stop if we got fewer results than the page size (last page)
      if (batch.length < pageSize) break;
      page++;
    }

    return all;
  }
}

// ─── Normalisers ──────────────────────────────────────────────────────────────

function normaliseSet(raw: ApiSet): NormalisedSet {
  return {
    code: String(raw.id ?? raw.code ?? '').toUpperCase(),
    name: String(raw.name ?? ''),
    releaseDate: raw.releaseDate ? new Date(raw.releaseDate) : null,
  };
}

function normaliseCard(raw: ApiCard, fallbackSetCode?: string): NormalisedCard {
  const setCode = extractSetCode(raw, fallbackSetCode);
  const cardNumber = extractCardNumber(raw);

  return {
    externalId: String(raw.id),
    name: String(raw.name ?? ''),
    setCode,
    cardNumber,
    color: normaliseColors(raw.color),
    type: normaliseType(raw.type),
    cost: toIntOrNull(raw.cost),
    power: toIntOrNull(raw.power),
    counter: toIntOrNull(raw.counter),
    rarity: normaliseRarity(raw.rarity),
    effectText: typeof raw.effect === 'string' ? raw.effect : null,
    imageUrlExternal: extractImageUrl(raw),
    rawJson: raw as unknown as Record<string, unknown>,
  };
}

function extractSetCode(raw: ApiCard, fallback?: string): string {
  if (typeof raw.set === 'string') return raw.set.toUpperCase();
  if (typeof raw.set === 'object' && raw.set !== null) {
    return String(raw.set.code ?? raw.set.id ?? '').toUpperCase();
  }
  if (typeof raw.code === 'string' && raw.code.includes('-')) {
    return raw.code.split('-')[0]?.toUpperCase() ?? '';
  }
  return (fallback ?? '').toUpperCase();
}

function extractCardNumber(raw: ApiCard): string {
  if (typeof raw.number === 'string') return raw.number;
  if (typeof raw.code === 'string') return raw.code;
  return String(raw.id);
}

function extractImageUrl(raw: ApiCard): string | null {
  if (typeof raw.image === 'string') return raw.image;
  if (raw.images) {
    const imgs = raw.images as Record<string, string>;
    return imgs['large'] ?? imgs['small'] ?? null;
  }
  return null;
}

function normaliseColors(raw: unknown): CardColor[] {
  const colorMap: Record<string, CardColor> = {
    red: 'RED', rouge: 'RED',
    green: 'GREEN', vert: 'GREEN',
    blue: 'BLUE', bleu: 'BLUE',
    purple: 'PURPLE', violet: 'PURPLE',
    black: 'BLACK', noir: 'BLACK',
    yellow: 'YELLOW', jaune: 'YELLOW',
  };

  const inputs = Array.isArray(raw) ? raw : [raw];
  const colors: CardColor[] = [];

  for (const val of inputs) {
    if (typeof val !== 'string') continue;
    const mapped = colorMap[val.toLowerCase()];
    if (mapped && !colors.includes(mapped)) colors.push(mapped);
  }

  return colors.length > 0 ? colors : ['BLACK'];
}

function normaliseType(raw: unknown): CardType {
  const typeMap: Record<string, CardType> = {
    leader: 'LEADER', lider: 'LEADER',
    character: 'CHARACTER', personnage: 'CHARACTER',
    event: 'EVENT', evenement: 'EVENT',
    stage: 'STAGE',
  };
  return typeMap[String(raw ?? '').toLowerCase()] ?? 'CHARACTER';
}

function normaliseRarity(raw: unknown): CardRarity {
  const rarityMap: Record<string, CardRarity> = {
    c: 'COMMON', common: 'COMMON',
    u: 'UNCOMMON', uncommon: 'UNCOMMON',
    r: 'RARE', rare: 'RARE',
    sr: 'SUPER_RARE', 'super rare': 'SUPER_RARE', super_rare: 'SUPER_RARE',
    sec: 'SECRET_RARE', 'secret rare': 'SECRET_RARE', secret_rare: 'SECRET_RARE',
    l: 'LEADER', leader: 'LEADER',
    p: 'PROMO', promo: 'PROMO',
  };
  return rarityMap[String(raw ?? '').toLowerCase()] ?? 'COMMON';
}

function toIntOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = parseInt(String(val), 10);
  return isNaN(n) ? null : n;
}
