import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  console.log('🌱 Seeding database...');

  // Seed initial card sets (will be populated by the sync job in Step 3)
  const sets = [
    { code: 'OP01', name: 'Romance Dawn', releaseDate: new Date('2022-12-02') },
    { code: 'OP02', name: 'Paramount War', releaseDate: new Date('2023-03-10') },
    { code: 'OP03', name: 'Pillars of Strength', releaseDate: new Date('2023-06-30') },
    { code: 'OP04', name: 'Kingdoms of Intrigue', releaseDate: new Date('2023-09-22') },
    { code: 'OP05', name: 'Awakening of the New Era', releaseDate: new Date('2023-12-08') },
    { code: 'OP06', name: 'Wings of the Captain', releaseDate: new Date('2024-04-26') },
    { code: 'OP07', name: '500 Years in the Future', releaseDate: new Date('2024-07-26') },
    { code: 'OP08', name: 'Two Legends', releaseDate: new Date('2024-09-27') },
    { code: 'OP09', name: 'The Four Emperors', releaseDate: new Date('2025-01-24') },
  ];

  for (const set of sets) {
    await prisma.cardSet.upsert({
      where: { code: set.code },
      update: { name: set.name, releaseDate: set.releaseDate },
      create: set,
    });
  }

  console.log(`✅ Seeded ${sets.length} card sets`);
  console.log('🌱 Seeding complete!');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
