/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { env } from '@/config/env.js';

/**
 * ONE-OFF: retires "designation" (the role is the only job title and rule scope).
 *
 *  1. Every `hr_policies` version scoped to a DESIGNATION whose payload differs from what that
 *     designation's role already gets on that date (its ROLE version, else the ORG version) is
 *     copied into the ROLE scope, using the role the old `designations` entry carried. It is
 *     skipped when a ROLE version already exists for the same type and effective date, or when
 *     the designation had no role.
 *  2. Every DESIGNATION-scoped `hr_policies` row is deleted.
 *  3. `users.designation` is unset (payslip snapshots keep their own text as history).
 *  4. The `designations` collection is dropped.
 *
 * Take a backup first. Dry run by default; nothing is written without `--apply`.
 *
 *   pnpm --filter @vastu/api exec tsx src/scripts/migrate-drop-designation.ts
 *   pnpm --filter @vastu/api exec tsx src/scripts/migrate-drop-designation.ts --apply
 */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, val) =>
    val && typeof val === 'object' && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : val,
  );

/** The latest version of one scope that started on or before `date`. */
const latest = (rows: any[], type: string, level: string, ref: string, date: string) =>
  rows
    .filter((r) => r.type === type && r.scopeLevel === level && (r.scopeRef ?? '') === ref && r.effectiveFrom <= date)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  const db = mongoose.connection.db!;
  const policies = db.collection('hr_policies');
  const users = db.collection('users');

  const hasDesignations = (await db.listCollections({ name: 'designations' }).toArray()).length > 0;
  const designations = hasDesignations ? await db.collection('designations').find().toArray() : [];
  const roleOf = new Map<string, string | null>(designations.map((d: any) => [d.name, d.role ?? null]));

  const all = await policies.find().toArray();
  const stale = all.filter((r: any) => r.scopeLevel === 'DESIGNATION');
  const live = [...all.filter((r: any) => r.scopeLevel !== 'DESIGNATION')];
  const copies: any[] = [];
  const skipped: string[] = [];

  for (const v of stale.sort((a: any, b: any) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1))) {
    const label = `${v.type} / ${v.scopeRef} / ${v.effectiveFrom}`;
    const role = roleOf.get(v.scopeRef) ?? null;
    if (!role) {
      skipped.push(`${label}: designation has no role`);
      continue;
    }
    const exists = live.some(
      (r) => r.type === v.type && r.scopeLevel === 'ROLE' && r.scopeRef === role && r.effectiveFrom === v.effectiveFrom && (r.tenantId ?? '') === (v.tenantId ?? ''),
    );
    if (exists) {
      skipped.push(`${label}: ${role} already has a version from that date`);
      continue;
    }
    const current = latest(live, v.type, 'ROLE', role, v.effectiveFrom) ?? latest(live, v.type, 'ORG', '', v.effectiveFrom);
    if (current && stable(current.payload) === stable(v.payload)) {
      skipped.push(`${label}: same as what ${role} already gets`);
      continue;
    }
    const rest: any = { ...v };
    delete rest._id;
    const copy: any = { ...rest, scopeLevel: 'ROLE', scopeRef: role, note: [v.note, `Was the "${v.scopeRef}" designation rule`].filter(Boolean).join(' - ') };
    copies.push(copy);
    live.push(copy);
  }

  const withText = await users.countDocuments({ designation: { $exists: true } });
  console.warn(
    `Database: ${mongoose.connection.name}  (${apply ? 'APPLY' : 'dry run'})\n` +
      `  designations collection: ${hasDesignations ? `${designations.length} entries` : 'absent'}\n` +
      `  DESIGNATION policy versions: ${stale.length}\n` +
      `    copied to ROLE scope: ${copies.length}\n` +
      `    not copied: ${skipped.length}${skipped.map((s) => `\n      - ${s}`).join('')}\n` +
      `  users with a designation field: ${withText}`,
  );
  if (!apply) {
    console.warn('\nDry run. Run again with --apply to write these changes.');
    return;
  }

  if (copies.length) await policies.insertMany(copies as any[]);
  const del = await policies.deleteMany({ scopeLevel: 'DESIGNATION' });
  const unset = await users.updateMany({ designation: { $exists: true } }, { $unset: { designation: '' } });
  if (hasDesignations) await db.collection('designations').drop();
  console.warn(
    `Done: ${copies.length} versions copied, ${del.deletedCount} DESIGNATION versions deleted, ${unset.modifiedCount} users cleaned, designations collection ${hasDesignations ? 'dropped' : 'was absent'}.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
