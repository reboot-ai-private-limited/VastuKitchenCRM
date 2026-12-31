import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import mongoose from 'mongoose';
import { brochureLibrarySchema } from '@vastu/contracts';
import { env } from '@/config/env.js';
import { createStorage } from '@/shared/storage/createStorage.js';
import { brochureLibrary } from '@/modules/proposals/infrastructure/brochureLibrary.js';

// Run from apps/api with node --import tsx src/scripts/seed-modular-kitchen.ts.
const storage = createStorage();
const library = brochureLibrary(storage);
const title = 'Modular Kitchen';
const files = [
  'l-shaped-modular-kitchen',
  'compact-modular-kitchen',
  'contemporary-island-kitchen',
  'modern-parallel-kitchen',
  'luxury-modular-kitchen-with-display-cabinet',
  'u-shaped-modular-kitchen',
  'island-modular-kitchen',
  'parallel-kitchen',
  'u-shaped-kitchen',
].map((slug) => ({
  name: slug.replaceAll('-', ' '),
  publicId: storage.rootFolder + '/brochure-master/catalog-' + slug + '.webp',
  kind: 'IMAGE',
  format: 'webp',
  resourceType: 'image',
  bytes: statSync('../web/public/images/modular-kitchen/' + slug + '.webp').size,
}));

async function seed() {
  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 8000 });
  const current = await library.list(true);
  if (current.entries.some((e) => e.title.trim().toLowerCase() === title.toLowerCase())) {
    console.log('Modular Kitchen already exists. No changes made.');
    return;
  }
  const id = randomUUID();
  const next = brochureLibrarySchema.parse({
    ...current,
    entries: [
      ...current.entries,
      {
        id,
        title,
        active: true,
        files,
        videos: [],
        description:
          'Transform your kitchen with our modular designs, offering both style and functionality. Crafted with premium materials, our kitchens are fully customisable to suit your space and preferences. With features like ergonomic layouts, soft-close drawers, and efficient storage solutions, our modular kitchens maximize space and ensure long-lasting durability.',
      },
    ],
  });
  const { revision } = await library.save(next);
  const saved = await library.entry(id, revision);
  const sales = await library.list(false);
  if (
    !sales.entries.some((e) => e.id === id) ||
    !saved.files.every((f) => sales.urls[f.publicId]?.endsWith('.webp'))
  )
    throw new Error('Verification failed');
  console.log(
    'Verified active brochure',
    saved.title,
    saved.files.length,
    'WebPs, revision',
    revision,
  );
}
try {
  await seed();
} catch (error) {
  console.error(error instanceof Error ? error.name : 'Seed failed');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
