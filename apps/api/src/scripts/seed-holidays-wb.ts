import mongoose from 'mongoose';
import { WB_HOLIDAY_YEARS, isWbHolidayYear, wbHolidayRows, wbHolidaysToCheck } from '@vastu/contracts';
import { env } from '@/config/env.js';
import { createBusinessClock } from '@/shared/time/businessClock.js';
import { HolidayUseCases } from '@/modules/hr/application/usecases/dayLedger.usecases.js';
import { MongoHolidayRepository } from '@/modules/hr/infrastructure/mongoAttendanceExtras.adapters.js';
import { MongoHrAudit } from '@/modules/hr/infrastructure/mongoHrSettings.adapters.js';
import { MongoPayrollRepository } from '@/modules/hr/infrastructure/mongoPayroll.adapters.js';

/**
 * DEMO DATA: the West Bengal government holiday list (public holidays and state holidays from the
 * Finance Department notifications for 2026 and 2027, see `packages/contracts/src/holidaysWb.ts`)
 * as holidays for West Bengal.
 *
 * It goes through the same rules as the "Load West Bengal holidays" button: a holiday already on
 * that day with that name is skipped, and a month whose payroll is finalized is left alone.
 * Dry run by default; nothing is written without `--apply`.
 *
 *   pnpm --filter @vastu/api exec tsx src/scripts/seed-holidays-wb.ts              (all listed years)
 *   pnpm --filter @vastu/api exec tsx src/scripts/seed-holidays-wb.ts 2027
 *   pnpm --filter @vastu/api exec tsx src/scripts/seed-holidays-wb.ts 2027 --apply
 */
async function main() {
  const apply = process.argv.includes('--apply');
  const wanted = process.argv.slice(2).filter((a) => /^\d{4}$/.test(a)).map(Number);
  const years = wanted.length ? wanted : [...WB_HOLIDAY_YEARS];
  const unknown = years.filter((y) => !isWbHolidayYear(y));
  if (unknown.length) throw new Error(`No West Bengal list for ${unknown.join(', ')}. Available: ${WB_HOLIDAY_YEARS.join(', ')}.`);

  await mongoose.connect(env.MONGO_URI);
  console.warn(`Database: ${mongoose.connection.name}  (${apply ? 'APPLY' : 'dry run'})`);

  const repo = new MongoHolidayRepository();
  const payrolls = new MongoPayrollRepository();
  const lock = {
    async isLocked(month: string) {
      const run = await payrolls.findRunByMonth(month);
      return !!run && (run.status === 'FINALIZED' || run.status === 'PAID');
    },
  };
  const useCases = new HolidayUseCases(repo, new MongoHrAudit(), createBusinessClock(env.BUSINESS_TIMEZONE), lock);

  for (const year of years) {
    if (!isWbHolidayYear(year)) continue;
    const rows = wbHolidayRows(year);
    const existing = await repo.all();
    const isTaken = (r: { date: string; name: string }) => existing.some((h) => h.date === r.date && h.name.toLowerCase() === r.name.toLowerCase());
    const fresh = rows.filter((r) => !isTaken(r));
    console.warn(`\n${year}: ${rows.length} in the list, ${rows.length - fresh.length} already there, ${fresh.length} to add`);
    for (const r of fresh) console.warn(`  + ${r.date}  ${r.name}`);
    const moon = wbHolidaysToCheck(year);
    if (moon.length) console.warn(`  Check before use (follow the moon, may move a day): ${moon.map((h) => `${h.date} ${h.name}`).join('; ')}`);
    if (!apply || fresh.length === 0) continue;
    const res = await useCases.saveMany(null, fresh);
    console.warn(`  Done: ${res.created} added, ${res.duplicates} already there, ${res.locked} in finalized months, ${res.failed} failed.`);
  }
  if (!apply) console.warn('\nDry run. Run again with --apply to write these holidays.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
