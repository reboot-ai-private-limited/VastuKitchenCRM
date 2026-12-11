import mongoose from 'mongoose';
import { env } from '@/config/env.js';

/**
 * ONE-OFF: the "Optional holiday" switch is gone, so the `optional` field of `hr_holidays` goes too.
 *
 * Holidays that had `optional: true` were counted as normal working days; after this change they
 * are normal holidays (paid days off). The dry run says how many there are and lists them so HR can
 * delete any that should not be a day off. Only the `optional` field is removed; nothing else changes.
 *
 * Take a backup first. Dry run by default; nothing is written without `--apply`.
 *
 *   pnpm --filter @vastu/api migrate:drop-optional-holiday
 *   pnpm --filter @vastu/api migrate:drop-optional-holiday -- --apply
 */
async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  const holidays = mongoose.connection.db!.collection('hr_holidays');

  const total = await holidays.countDocuments({});
  const withField = await holidays.countDocuments({ optional: { $exists: true } });
  const optionalOnes = await holidays.find({ optional: true }).sort({ date: 1 }).toArray();

  console.warn(
    `Database: ${mongoose.connection.name}  (${apply ? 'APPLY' : 'dry run'})\n` +
      `  holidays: ${total}\n` +
      `  with an "optional" field: ${withField}\n` +
      `  marked optional (will become normal holidays): ${optionalOnes.length}` +
      optionalOnes.map((h) => `\n    - ${String(h['date'])} ${String(h['name'])}`).join(''),
  );
  if (!apply) {
    console.warn('\nDry run. Run again with --apply to write these changes.');
    return;
  }

  const res = await holidays.updateMany({ optional: { $exists: true } }, { $unset: { optional: '' } });
  console.warn(`Done: the optional field removed from ${res.modifiedCount} holidays.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
