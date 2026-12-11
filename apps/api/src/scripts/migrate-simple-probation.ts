/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { PROBATION_BASE_DATE } from '@vastu/contracts';
import { env } from '@/config/env.js';

/**
 * ONE-OFF: probation & notice becomes one always-in-force company value `{ months, noticeDays }`.
 *
 *  1. The current company (ORG) `probation` version (the latest one that has started) is rewritten
 *     to `{ months, noticeDays: noticeDaysConfirmed }`, moved to the fixed base start date, with
 *     its note cleared. The notice on probation is dropped. No company version = nothing written
 *     (the default applies).
 *  2. Every other company version, and every version scoped to an employment type, role or person,
 *     is deleted.
 *
 * Probation end dates already on people's profiles are not touched. Take a backup first. Dry run by
 * default; nothing is written without `--apply`.
 *
 *   pnpm --filter @vastu/api migrate:simple-probation
 *   pnpm --filter @vastu/api migrate:simple-probation -- --apply
 */
export function simpleProbation(old: any): { months: number; noticeDays: number } {
  const clamp = (v: unknown, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.round(n))) : fallback;
  };
  return {
    months: clamp(old?.months, 24, 6),
    noticeDays: clamp(old?.noticeDays ?? old?.noticeDaysConfirmed, 365, 30),
  };
}

/** The company version in force today: the latest start date not after `today`, else the earliest. */
export function pickCurrent<T extends { effectiveFrom: string }>(org: T[], today: string): T | null {
  const sorted = [...org].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return [...sorted].reverse().find((r) => r.effectiveFrom <= today) ?? sorted[0] ?? null;
}

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  const policies = mongoose.connection.db!.collection('hr_policies');

  const rows = await policies.find({ type: 'probation' }).toArray();
  const org = rows.filter((r: any) => r.scopeLevel === 'ORG');
  const other = rows.filter((r: any) => r.scopeLevel !== 'ORG');
  const today = new Date().toISOString().slice(0, 10);
  const current: any = pickCurrent(org as any[], today);
  const olderOrg = org.filter((r: any) => r !== current && r._id !== current?._id);
  const next = current ? simpleProbation(current.payload) : null;

  console.warn(
    `Database: ${mongoose.connection.name}  (${apply ? 'APPLY' : 'dry run'})\n` +
      `  probation versions: ${rows.length} (${org.length} company, ${other.length} other scopes)\n` +
      (current && next
        ? `  keep the version from ${current.effectiveFrom} as ${next.months} months, ${next.noticeDays} days notice, starting ${PROBATION_BASE_DATE}` +
          (current.payload?.noticeDaysOnProbation !== undefined ? ` (notice on probation ${current.payload.noticeDaysOnProbation} dropped)` : '')
        : '  no company version: nothing to rewrite (the default applies)') +
      `\n  other company versions to delete: ${olderOrg.length}` +
      olderOrg.map((r: any) => `\n    - from ${r.effectiveFrom}`).join('') +
      `\n  versions of other scopes to delete: ${other.length}` +
      other.map((r: any) => `\n    - ${r.scopeLevel}${r.scopeRef ? ` ${r.scopeRef}` : ''} from ${r.effectiveFrom}: ${r.payload?.months ?? '?'} months`).join(''),
  );
  if (!apply) {
    console.warn('\nDry run. Run again with --apply to write these changes.');
    return;
  }

  const ids = [...olderOrg, ...other].map((r: any) => r._id);
  const del = ids.length ? await policies.deleteMany({ _id: { $in: ids } }) : { deletedCount: 0 };
  let rewritten = 0;
  if (current && next) {
    const res = await policies.updateOne({ _id: current._id }, { $set: { payload: next, effectiveFrom: PROBATION_BASE_DATE, note: null } });
    rewritten = res.modifiedCount;
  }
  console.warn(`Done: ${rewritten} version rewritten, ${del.deletedCount} versions deleted.`);
}

// Only run when started as a script, so the mapping can be imported in a test.
if (process.argv[1]?.includes('migrate-simple-probation')) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
