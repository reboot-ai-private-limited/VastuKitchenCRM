import mongoose from 'mongoose';
import { env } from '@/config/env.js';
import { isStateCode, toStateCode } from '@vastu/contracts';

/**
 * ONE-OFF: states are now picked from one list of codes. This finds work states (people) and
 * holiday states that are not valid codes, and fixes the ones it can read (lower case, an older
 * code like OR or TS, or a full name). Anything else is listed for a person to choose.
 * Professional-tax and LWF bands keyed by an unknown state are only reported (change them in
 * HR settings). Safe to run again.
 *
 *   pnpm --filter @vastu/api backfill:state-codes          # report only
 *   pnpm --filter @vastu/api backfill:state-codes --yes    # fix what can be read
 */
async function main() {
  const apply = process.argv.includes('--yes');
  await mongoose.connect(env.MONGO_URI);
  const db = mongoose.connection.db!;
  let fixed = 0;
  const unknown: string[] = [];

  for (const d of await db.collection('hr_employees').find({ workState: { $nin: [null, ''] } }).toArray()) {
    const v = String(d['workState']);
    if (isStateCode(v)) continue;
    const code = toStateCode(v);
    if (!code) {
      unknown.push(`employee profile ${String(d['userId'])}: "${v}"`);
      continue;
    }
    console.log(`${apply ? 'fix ' : 'would fix'}  employee ${String(d['userId'])}: ${v} → ${code}`);
    if (apply) await db.collection('hr_employees').updateOne({ _id: d._id }, { $set: { workState: code } });
    fixed++;
  }

  for (const h of await db.collection('hr_holidays').find({ states: { $exists: true, $ne: [] } }).toArray()) {
    const states = (h['states'] as string[]) ?? [];
    if (states.every(isStateCode)) continue;
    const next = states.map((s) => toStateCode(s));
    if (next.some((c) => c === null)) {
      unknown.push(`holiday ${String(h['name'])}: ${states.join(', ')}`);
      continue;
    }
    console.log(`${apply ? 'fix ' : 'would fix'}  holiday ${String(h['name'])}: ${states.join(', ')} → ${next.join(', ')}`);
    if (apply) await db.collection('hr_holidays').updateOne({ _id: h._id }, { $set: { states: next } });
    fixed++;
  }

  for (const p of await db.collection('hr_policies').find({ type: { $in: ['statutory.in'] } }).toArray()) {
    const payload = (p['payload'] ?? {}) as { pt?: Record<string, unknown>; lwf?: Record<string, unknown> };
    for (const key of [...Object.keys(payload.pt ?? {}), ...Object.keys(payload.lwf ?? {})])
      if (key !== 'DEFAULT' && !isStateCode(key)) unknown.push(`statutory rule from ${String(p['effectiveFrom'])}: state "${key}"`);
  }

  console.log(`\n${fixed} ${apply ? 'fixed' : 'can be fixed'}.`);
  if (unknown.length) console.log(`Needs a person to choose:\n  ${unknown.join('\n  ')}`);
  if (!apply && fixed) console.log('Run again with --yes to apply.');
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
