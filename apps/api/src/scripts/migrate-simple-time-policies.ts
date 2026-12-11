/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { SIMPLE_POLICY_BASE_DATE } from '@vastu/contracts';
import { env } from '@/config/env.js';
import { simpleOvertime } from './migrate-simple-overtime.js';
import { pickCurrent } from './migrate-simple-probation.js';

/**
 * ONE-OFF: shifts (`attendance`), weekly days off (`weeklyOff`) and `overtime` each become one
 * company value, starting from the base date. After this, shifts and weekly days off get later
 * versions only from the settings screen, each starting on the 1st of a month after the current one.
 *
 *  1. The company (ORG) version of each type in force today (the latest start date not after today,
 *     else the earliest) is rewritten to the simple shape, moved to the fixed base start date, with
 *     its note cleared. No company version = nothing written (the default applies).
 *  2. Every other company version (older or future) and every version scoped to an employment type,
 *     role or person is deleted.
 *
 * Shifts keep only start time, grace, full-day hours, half-day hours and the missing check-out rule
 * (name, end, break, "use shift hours" and late marks are dropped). Weekly off keeps the rule text.
 * Overtime is brought to `{ mode, standardMinutes, ratePerHour }`.
 *
 * The old per-role weekly-off rules (`hrweeklyoffs`, key `roles`) are no longer read; they are left
 * in the database untouched. Take a backup first. Dry run by default; nothing is written without
 * `--apply`.
 *
 *   pnpm --filter @vastu/api migrate:simple-time-policies
 *   pnpm --filter @vastu/api migrate:simple-time-policies -- --apply
 */
export const TIME_POLICY_TYPES = ['attendance', 'weeklyOff', 'overtime'] as const;
export type TimePolicyType = (typeof TIME_POLICY_TYPES)[number];

export function simpleAttendance(old: any): {
  shiftStart: string;
  graceMinutes: number;
  fullDayHours: number;
  halfDayHours: number;
  missingCheckout: 'FULL' | 'HALF';
} {
  const clamp = (v: unknown, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : fallback;
  };
  return {
    shiftStart: typeof old?.shiftStart === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(old.shiftStart) ? old.shiftStart : '10:00',
    graceMinutes: Math.round(clamp(old?.graceMinutes, 240, 15)),
    fullDayHours: clamp(old?.fullDayHours, 24, 0),
    halfDayHours: clamp(old?.halfDayHours, 24, 0),
    missingCheckout: old?.missingCheckout === 'HALF' ? 'HALF' : 'FULL',
  };
}

export function simpleWeeklyOff(old: any): { rule: string } {
  const rule = typeof old?.rule === 'string' && old.rule.trim().length >= 3 ? old.rule.trim().toUpperCase() : 'SUN';
  return { rule };
}

export function simplePayload(type: TimePolicyType, old: any): unknown {
  return type === 'attendance' ? simpleAttendance(old) : type === 'weeklyOff' ? simpleWeeklyOff(old) : simpleOvertime(old);
}

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  const policies = mongoose.connection.db!.collection('hr_policies');
  const today = new Date().toISOString().slice(0, 10);
  const lines: string[] = [`Database: ${mongoose.connection.name}  (${apply ? 'APPLY' : 'dry run'})`];
  const deletes: any[] = [];
  const rewrites: Array<{ _id: any; payload: unknown }> = [];

  for (const type of TIME_POLICY_TYPES) {
    const rows = await policies.find({ type }).toArray();
    const org = rows.filter((r: any) => r.scopeLevel === 'ORG');
    const other = rows.filter((r: any) => r.scopeLevel !== 'ORG');
    const current: any = pickCurrent(org as any[], today);
    const olderOrg = org.filter((r: any) => r !== current && String(r._id) !== String(current?._id));
    lines.push(
      `\n${type}: ${rows.length} versions (${org.length} company, ${other.length} other scopes)`,
      current
        ? `  keep the company version from ${current.effectiveFrom} as ${JSON.stringify(simplePayload(type, current.payload))}, starting ${SIMPLE_POLICY_BASE_DATE}`
        : '  no company version: nothing to rewrite (the default applies)',
      `  other company versions to delete: ${olderOrg.length}${olderOrg.map((r: any) => `\n    - from ${r.effectiveFrom}`).join('')}`,
      `  versions of other scopes to delete: ${other.length}${other.map((r: any) => `\n    - ${r.scopeLevel}${r.scopeRef ? ` ${r.scopeRef}` : ''} from ${r.effectiveFrom}`).join('')}`,
    );
    deletes.push(...olderOrg.map((r: any) => r._id), ...other.map((r: any) => r._id));
    if (current) rewrites.push({ _id: current._id, payload: simplePayload(type, current.payload) });
  }
  console.warn(lines.join('\n'));
  if (!apply) {
    console.warn('\nDry run. Run again with --apply to write these changes.');
    return;
  }
  // Delete first, so the moved version cannot collide with an older one on the same start date.
  const del = deletes.length ? await policies.deleteMany({ _id: { $in: deletes } }) : { deletedCount: 0 };
  let rewritten = 0;
  for (const r of rewrites) {
    const res = await policies.updateOne({ _id: r._id }, { $set: { payload: r.payload, effectiveFrom: SIMPLE_POLICY_BASE_DATE, note: null } });
    rewritten += res.modifiedCount;
  }
  console.warn(`Done: ${rewritten} versions rewritten, ${del.deletedCount} versions deleted.`);
}

// Only run when started as a script, so the mapping can be imported in a test.
if (process.argv[1]?.includes('migrate-simple-time-policies')) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
