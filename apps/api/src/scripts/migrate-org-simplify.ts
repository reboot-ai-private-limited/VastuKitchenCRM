import mongoose from 'mongoose';
import { env } from '@/config/env.js';

/**
 * ONE-OFF: simplifies HR Masters > Organisation.
 *
 *  1. `head` (free-text department head) is unset on every `hr_departments` row.
 *  2. `type` (Office / Factory / Site) is unset on every `hr_work_locations` row.
 *
 * Take a backup first. Dry run by default; nothing is written without `--apply`.
 *
 *   pnpm --filter @vastu/api exec tsx src/scripts/migrate-org-simplify.ts
 *   pnpm --filter @vastu/api exec tsx src/scripts/migrate-org-simplify.ts --apply
 */
async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  const db = mongoose.connection.db!;
  const departments = db.collection('hr_departments');
  const locations = db.collection('hr_work_locations');

  const withHead = await departments.countDocuments({ head: { $exists: true } });
  const withType = await locations.countDocuments({ type: { $exists: true } });
  console.warn(
    `Database: ${mongoose.connection.name}  (${apply ? 'APPLY' : 'dry run'})\n` +
      `  hr_departments with a head field: ${withHead}\n` +
      `  hr_work_locations with a type field: ${withType}`,
  );
  if (!apply) {
    console.warn('\nDry run. Run again with --apply to write these changes.');
    return;
  }

  const d = await departments.updateMany({ head: { $exists: true } }, { $unset: { head: '' } });
  const l = await locations.updateMany({ type: { $exists: true } }, { $unset: { type: '' } });
  console.warn(`Done: ${d.modifiedCount} departments and ${l.modifiedCount} locations cleaned.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
