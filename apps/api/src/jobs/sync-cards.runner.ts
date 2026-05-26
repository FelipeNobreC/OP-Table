#!/usr/bin/env node
/**
 * CLI runner for the card sync job.
 *
 * Usage:
 *   npx tsx src/jobs/sync-cards.runner.ts [options]
 *
 * Options:
 *   --sets OP01,OP02   Only sync specific sets (comma-separated)
 *   --skip-images      Skip image download (only sync card metadata)
 *   --no-hd            Use images from apitcg.com instead of optcgapi.com HD
 *   --dry-run          Print what would be synced without writing to DB
 *
 * Scheduling with cron (run weekly on Sundays at 3am):
 *   0 3 * * 0 cd /app && node dist/jobs/sync-cards.runner.js >> /var/log/sync-cards.log 2>&1
 */

import { syncCards } from './sync-cards.js';
import { prisma } from '../lib/prisma.js';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flags = parseFlags(args);

  if (flags['help']) {
    printHelp();
    process.exit(0);
  }

  if (flags['dry-run']) {
    console.log('[sync] DRY RUN — no changes will be written');
    // TODO: implement dry-run mode in syncCards
    process.exit(0);
  }

  console.log('╔══════════════════════════════════╗');
  console.log('║   OP Table — Card Sync Job       ║');
  console.log('╚══════════════════════════════════╝');
  console.log(`Started at: ${new Date().toISOString()}`);

  try {
    const result = await syncCards({
      onlySets: flags['sets'] ? String(flags['sets']).split(',') : [],
      skipImages: Boolean(flags['skip-images']),
      useHdImages: !flags['no-hd'],
    });

    console.log('\n┌─ Summary ──────────────────────────────┐');
    console.log(`│  Sets upserted:    ${result.setsUpserted.toString().padStart(6)}`);
    console.log(`│  Cards upserted:   ${result.cardsUpserted.toString().padStart(6)}`);
    console.log(`│  Images stored:    ${result.imagesDownloaded.toString().padStart(6)}`);
    console.log(`│  Errors:           ${result.errors.length.toString().padStart(6)}`);
    console.log(`│  Duration:         ${(result.durationMs / 1000).toFixed(1).padStart(5)}s`);
    console.log('└────────────────────────────────────────┘');

    if (result.errors.length > 0) {
      console.error('\nErrors encountered:');
      result.errors.slice(0, 20).forEach((e) => console.error(' •', e));
      if (result.errors.length > 20) {
        console.error(`  ... and ${result.errors.length - 20} more`);
      }
      process.exit(1);
    }

    process.exit(0);
  } catch (err) {
    console.error('[sync] Fatal error:', err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseFlags(args: string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg) continue;
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    }
  }
  return flags;
}

function printHelp(): void {
  console.log(`
Usage: npx tsx src/jobs/sync-cards.runner.ts [options]

Options:
  --sets <codes>    Comma-separated set codes to sync (e.g. OP01,OP02)
  --skip-images     Skip image download (metadata only)
  --no-hd           Use apitcg images instead of optcgapi HD images
  --dry-run         Print what would be synced without writing
  --help            Show this help

Examples:
  npx tsx src/jobs/sync-cards.runner.ts
  npx tsx src/jobs/sync-cards.runner.ts --sets OP01,OP02
  npx tsx src/jobs/sync-cards.runner.ts --skip-images

Scheduling:
  Add to crontab to run weekly (Sunday 3am):
  0 3 * * 0 cd /app && node dist/jobs/sync-cards.runner.js
`);
}

void main();
