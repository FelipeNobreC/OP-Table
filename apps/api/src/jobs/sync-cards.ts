/**
 * Card synchronisation job.
 *
 * Strategy:
 * 1. Fetch all sets from apitcg.com (primary)
 * 2. For each set, fetch all cards from apitcg.com
 * 3. Enrich image URLs using optcgapi.com (HD images)
 * 4. Download all images and upload to storage
 * 5. Upsert cards and sets into the database (idempotent)
 *
 * PRIMARY API CHOICE — apitcg.com:
 *   - Returns complete card data: name, set, color, type, cost, power, counter, rarity, effect
 *   - Has a paginated /cards endpoint covering all sets at once
 *   - Stable IDs usable as external_id
 *
 * COMPLEMENT — optcgapi.com:
 *   - Higher-resolution card images
 *   - Used to replace image URLs after the primary sync
 */

import pLimit from 'p-limit';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { createStorageProvider } from '../lib/storage.js';
import { fetchBuffer } from '../lib/http-client.js';
import { ApiTcgAdapter } from './adapters/apitcg.adapter.js';
import { fetchHdImageMap } from './adapters/optcgapi.adapter.js';
import type { NormalisedCard, NormalisedSet } from './adapters/types.js';

// ─── Configuration ────────────────────────────────────────────────────────────

interface SyncOptions {
  /** Max parallel image downloads */
  imageParallelism?: number;
  /** Max parallel card upserts */
  dbParallelism?: number;
  /** Skip image download and upload */
  skipImages?: boolean;
  /** Specific sets to sync (sync all if empty) */
  onlySets?: string[];
  /** Use HD images from optcgapi.com (slower but better quality) */
  useHdImages?: boolean;
}

export interface SyncResult {
  setsUpserted: number;
  cardsUpserted: number;
  imagesDownloaded: number;
  errors: string[];
  durationMs: number;
}

// ─── Main sync function ───────────────────────────────────────────────────────

export async function syncCards(options: SyncOptions = {}): Promise<SyncResult> {
  const {
    imageParallelism = 5,
    dbParallelism = 10,
    skipImages = false,
    onlySets = [],
    useHdImages = true,
  } = options;

  const start = Date.now();
  const errors: string[] = [];
  let setsUpserted = 0;
  let cardsUpserted = 0;
  let imagesDownloaded = 0;

  const storage = createStorageProvider();
  const adapter = new ApiTcgAdapter();
  const imageLimit = pLimit(imageParallelism);
  const dbLimit = pLimit(dbParallelism);

  console.log(`[sync] Starting card sync using ${adapter.name}...`);

  // ── Step 1: Fetch and upsert sets ─────────────────────────────────────────
  console.log('[sync] Fetching sets...');
  const sets = await adapter.fetchSets();
  const filteredSets = onlySets.length > 0
    ? sets.filter((s) => onlySets.map((x) => x.toUpperCase()).includes(s.code))
    : sets;

  console.log(`[sync] Found ${filteredSets.length} sets to sync`);

  for (const set of filteredSets) {
    await upsertSet(set);
    setsUpserted++;
  }

  // ── Step 2: Fetch and upsert cards ────────────────────────────────────────
  console.log('[sync] Fetching all cards...');

  let allCards: NormalisedCard[] = [];

  if (adapter.fetchAllCards) {
    allCards = await adapter.fetchAllCards();
    // Filter to requested sets if specified
    if (onlySets.length > 0) {
      const setFilter = new Set(onlySets.map((s) => s.toUpperCase()));
      allCards = allCards.filter((c) => setFilter.has(c.setCode));
    }
  } else {
    for (const set of filteredSets) {
      const cards = await adapter.fetchCardsBySet(set.code);
      allCards.push(...cards);
    }
  }

  console.log(`[sync] Found ${allCards.length} cards to sync`);

  // ── Step 3: Optionally enrich with HD images ──────────────────────────────
  if (useHdImages && !skipImages) {
    const setCodes = [...new Set(allCards.map((c) => c.setCode))];
    console.log(`[sync] Fetching HD image URLs for ${setCodes.length} sets...`);

    const hdMaps = new Map<string, Map<string, string>>();
    await Promise.all(
      setCodes.map((code) =>
        fetchHdImageMap(code).then((m) => hdMaps.set(code, m)).catch((err: unknown) => {
          console.warn(`[sync] HD images for ${code} failed:`, err);
        }),
      ),
    );

    // Replace image URLs where HD version is available
    for (const card of allCards) {
      const hdUrl = hdMaps.get(card.setCode)?.get(card.cardNumber);
      if (hdUrl) card.imageUrlExternal = hdUrl;
    }
  }

  // ── Step 4: Upsert cards + download images ────────────────────────────────
  const upsertResults = await Promise.all(
    allCards.map((card) =>
      dbLimit(async () => {
        try {
          const upserted = await upsertCard(card);
          cardsUpserted++;

          // Download and store image
          if (!skipImages && card.imageUrlExternal && !upserted.imageUrlLocal) {
            await imageLimit(async () => {
              try {
                const { url } = await downloadAndStoreImage(
                  card.imageUrlExternal!,
                  card.cardNumber,
                  storage,
                );
                await prisma.card.update({
                  where: { id: upserted.id },
                  data: { imageUrlLocal: url, syncedAt: new Date() },
                });
                imagesDownloaded++;
                console.log(`[sync] ✓ ${card.cardNumber} — ${card.name}`);
              } catch (imgErr) {
                const msg = `Image download failed for ${card.cardNumber}: ${String(imgErr)}`;
                errors.push(msg);
                console.warn(`[sync] ✗ ${msg}`);
              }
            });
          } else {
            console.log(`[sync] ↑ upserted ${card.cardNumber} — ${card.name}`);
          }
        } catch (err) {
          const msg = `Card upsert failed for ${card.externalId}: ${String(err)}`;
          errors.push(msg);
          console.error(`[sync] ✗ ${msg}`);
        }
      }),
    ),
  );

  void upsertResults; // results are side-effected above

  const durationMs = Date.now() - start;
  console.log(
    `[sync] Done in ${(durationMs / 1000).toFixed(1)}s — ` +
    `${setsUpserted} sets, ${cardsUpserted} cards, ${imagesDownloaded} images. ` +
    `${errors.length} errors.`,
  );

  return { setsUpserted, cardsUpserted, imagesDownloaded, errors, durationMs };
}

// ─── DB helpers ───────────────────────────────────────────────────────────────

async function upsertSet(set: NormalisedSet): Promise<void> {
  if (!set.code) return;
  await prisma.cardSet.upsert({
    where: { code: set.code },
    update: { name: set.name, releaseDate: set.releaseDate },
    create: { code: set.code, name: set.name, releaseDate: set.releaseDate },
  });
}

async function upsertCard(card: NormalisedCard) {
  // Ensure the set exists before inserting (foreign key)
  await prisma.cardSet.upsert({
    where: { code: card.setCode },
    update: {},
    create: { code: card.setCode, name: card.setCode, releaseDate: null },
  });

  return prisma.card.upsert({
    where: { externalId: card.externalId },
    update: {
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
      rawJson: card.rawJson as Prisma.InputJsonValue,
      syncedAt: new Date(),
    },
    create: {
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
      rawJson: card.rawJson as Prisma.InputJsonValue,
    },
  });
}

// ─── Image helpers ────────────────────────────────────────────────────────────

async function downloadAndStoreImage(
  url: string,
  cardNumber: string,
  storage: ReturnType<typeof createStorageProvider>,
): Promise<{ key: string; url: string }> {
  const buffer = await fetchBuffer(url, { timeoutMs: 15_000, maxRetries: 3 });
  const ext = url.split('.').at(-1)?.split('?')[0] ?? 'jpg';
  const key = `cards/${cardNumber.replace('/', '_')}.${ext}`;
  const contentType = ext === 'png' ? 'image/png' : 'image/jpeg';
  const storedUrl = await storage.upload(key, buffer, contentType);
  return { key, url: storedUrl };
}
