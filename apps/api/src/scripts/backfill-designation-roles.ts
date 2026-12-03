import mongoose from 'mongoose';
import { env } from '@/config/env.js';
import { majorityRole } from '@/modules/identity/domain/designation.rules.js';

/**
 * ONE-OFF: designations made before they carried app access have none. For each, set it to the
 * role most of its people hold. A tie, or a designation nobody holds, is left for HR to choose
 * (the Designations screen asks). Safe to run again: only blank ones are touched.
 *
 *   pnpm --filter @vastu/api backfill:designation-roles          # report only
 *   pnpm --filter @vastu/api backfill:designation-roles --yes    # do it
 */
async function main() {
  const apply = process.argv.includes('--yes');
  await mongoose.connect(env.MONGO_URI);
  const db = mongoose.connection.db!;
  const designations = db.collection('designations');
  const users = db.collection('users');

  const blanks = await designations
    .find({ $or: [{ role: null }, { role: { $exists: false } }] })
    .toArray();
  let set = 0;
  const left: string[] = [];
  for (const d of blanks) {
    const holders = await users
      .find(
        { designation: { $regex: `^${String(d['name']).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' }, onboarding: { $ne: 'DRAFT' }, role: { $ne: 'CUSTOMER' } },
        { projection: { role: 1 } },
      )
      .toArray();
    const role = majorityRole(holders.map((u) => String(u['role'])));
    if (!role) {
      left.push(String(d['name']));
      continue;
    }
    console.log(`${apply ? 'set ' : 'would set'}  ${d['name']} → ${role} (${holders.length} people)`);
    if (apply) await designations.updateOne({ _id: d._id }, { $set: { role } });
    set++;
  }
  console.log(`\n${set} designation(s) ${apply ? 'filled in' : 'can be filled in'}.`);
  if (left.length) console.log(`Needs a choice in HR settings → Designations: ${left.join(', ')}`);
  if (!apply && set) console.log('Run again with --yes to apply.');
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
