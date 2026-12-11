/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { env } from '@/config/env.js';

/**
 * ONE-OFF: overtime becomes one simple company rule `{ mode, standardMinutes, ratePerHour }`.
 *
 *  1. Every company (ORG) `overtime` version in `hr_policies` is rewritten to the new shape, with
 *     a fixed rate an hour (the old fixed rate when the rate base was FIXED, else ₹100). Multipliers,
 *     caps, rounding, the minimum, the rate base and the divisor are dropped. Versions already in the
 *     new shape are left alone.
 *  2. Every `overtime` version scoped to anything but the company (employment type, role, person,
 *     and the retired designation) is deleted.
 *
 * Finalized payslips are not touched: they keep the overtime block they were worked out with, and
 * the payslip screens still read it. Take a backup first. Dry run by default; nothing is written
 * without `--apply`.
 *
 *   pnpm --filter @vastu/api exec tsx src/scripts/migrate-simple-overtime.ts
 *   pnpm --filter @vastu/api exec tsx src/scripts/migrate-simple-overtime.ts --apply
 */
const isNewShape = (p: any): boolean => !!p && typeof p.ratePerHour === 'number';

/** The new payload for an old one. */
export function simpleOvertime(old: any): { mode: 'OFF' | 'PAY'; standardMinutes: number; ratePerHour: number } {
  const own = Number(old?.ratePerHour);
  const fixed = old?.rateBase === 'FIXED' ? Number(old?.fixedPerHour) : NaN;
  const raw = Number.isFinite(own) && own > 0 ? own : Number.isFinite(fixed) && fixed > 0 ? fixed : 100;
  const std = Number(old?.standardMinutes);
  return {
    mode: old?.mode === 'PAY' ? 'PAY' : 'OFF',
    standardMinutes: Number.isFinite(std) ? Math.min(960, Math.max(60, Math.round(std))) : 480,
    ratePerHour: Math.min(100000, Math.max(1, Math.round(raw))),
  };
}

/** What the old rule did that the new one cannot, in words. */
const lost = (old: any): string[] => {
  const out: string[] = [];
  const m = old?.multipliers;
  if (m) out.push(`multipliers ${m.WORKING_DAY}/${m.WEEKLY_OFF}/${m.HOLIDAY} dropped`);
  if (old?.rateBase && old.rateBase !== 'FIXED') out.push('pay based on salary becomes a fixed ₹ an hour');
  if (old?.roundTo) out.push(`rounding to ${old.roundTo} min dropped`);
  if (old?.minMinutesToCount) out.push(`minimum ${old.minMinutesToCount} min dropped`);
  const c = old?.caps;
  if (c && (c.dayMinutes || c.weekMinutes || c.monthMinutes)) out.push('caps dropped');
  return out;
};

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  const policies = mongoose.connection.db!.collection('hr_policies');

  const rows = await policies.find({ type: 'overtime' }).toArray();
  const org = rows.filter((r: any) => r.scopeLevel === 'ORG');
  const other = rows.filter((r: any) => r.scopeLevel !== 'ORG');
  const toRewrite = org.filter((r: any) => !isNewShape(r.payload));

  console.warn(
    `Database: ${mongoose.connection.name}  (${apply ? 'APPLY' : 'dry run'})\n` +
      `  overtime versions: ${rows.length} (${org.length} company, ${other.length} other scopes)\n` +
      `  company versions to rewrite: ${toRewrite.length}${org.length - toRewrite.length ? ` (${org.length - toRewrite.length} already in the new shape)` : ''}` +
      toRewrite
        .map((r: any) => {
          const n = simpleOvertime(r.payload);
          const dropped = lost(r.payload);
          return `\n    - from ${r.effectiveFrom}: ${n.mode}, ${n.standardMinutes} min day, ₹${n.ratePerHour} an hour${dropped.length ? `  (${dropped.join('; ')})` : ''}`;
        })
        .join('') +
      `\n  versions of other scopes to delete: ${other.length}` +
      other.map((r: any) => `\n    - ${r.scopeLevel}${r.scopeRef ? ` ${r.scopeRef}` : ''} from ${r.effectiveFrom}: ${r.payload?.mode ?? '?'}`).join(''),
  );
  if (!apply) {
    console.warn('\nDry run. Run again with --apply to write these changes.');
    return;
  }

  let rewritten = 0;
  for (const r of toRewrite) {
    const res = await policies.updateOne({ _id: r._id }, { $set: { payload: simpleOvertime(r.payload) } });
    rewritten += res.modifiedCount;
  }
  const del = other.length ? await policies.deleteMany({ type: 'overtime', scopeLevel: { $ne: 'ORG' } }) : { deletedCount: 0 };
  console.warn(`Done: ${rewritten} company versions rewritten, ${del.deletedCount} other-scope versions deleted.`);
}

// Only run when started as a script, so the mapping can be imported in a test.
if (process.argv[1]?.includes('migrate-simple-overtime')) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
