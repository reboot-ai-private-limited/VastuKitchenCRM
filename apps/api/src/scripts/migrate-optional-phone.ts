/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { env } from '@/config/env.js';

/**
 * ONE-OFF: a customer may now have no phone number. The unique index on `phone` in users and leads
 * has to cover only documents that have one, or the second customer without a number is refused.
 * Safe to run twice. Dry run by default; nothing is written without `--apply`.
 *
 *   pnpm --filter @vastu/api migrate:optional-phone
 *   pnpm --filter @vastu/api migrate:optional-phone -- --apply
 */
export const needsSwap = (indexes: any[]): boolean => {
  const phone = indexes.find((i) => i.name === 'phone_1');
  return !phone?.partialFilterExpression;
};

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI, { autoIndex: false });
  const db = mongoose.connection.db!;
  console.warn(`Database: ${mongoose.connection.name}  (${apply ? 'APPLY' : 'dry run'})`);
  for (const name of ['users', 'leads']) {
    const c = db.collection(name);
    const indexes = await c.indexes();
    if (!needsSwap(indexes)) {
      console.warn(`${name}: already done`);
      continue;
    }
    console.warn(`${name}: phone index to be replaced`);
    if (!apply) continue;
    if (indexes.some((i) => i.name === 'phone_1')) await c.dropIndex('phone_1');
    await c.createIndex({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
    console.warn(`${name}: done`);
  }
  if (!apply) console.warn('\nDry run. Run again with --apply to write these changes.');
}

if (process.argv[1]?.includes('migrate-optional-phone')) {
  main()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
