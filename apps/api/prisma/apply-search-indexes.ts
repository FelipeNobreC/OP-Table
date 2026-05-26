/**
 * Apply pg_trgm extension and search indexes to the database.
 * Run after `prisma migrate dev` or `prisma db push`:
 *   npx tsx prisma/apply-search-indexes.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { prisma } from '../src/lib/prisma.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const sql = readFileSync(
    join(__dirname, 'migrations/001_trgm_search/migration.sql'),
    'utf8',
  );

  console.log('Applying pg_trgm extension and search indexes...');

  // Execute each statement separately
  const statements = sql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('--'));

  for (const stmt of statements) {
    await prisma.$executeRawUnsafe(stmt);
    console.log(`✓ ${stmt.slice(0, 60)}...`);
  }

  console.log('Done!');
}

main()
  .catch(console.error)
  .finally(() => void prisma.$disconnect());
