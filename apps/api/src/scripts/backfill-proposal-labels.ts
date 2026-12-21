/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { env } from '@/config/env.js';

/**
 * ONE-OFF, safe to run again. Fills in what proposals made before this release lack:
 *  - product types, copied from the lead's interests;
 *  - the "won" mark, on the latest proposal sent before a lead that is Won now was won.
 * A lead that was won and has since started a new project is not marked.
 *
 *   pnpm --filter @vastu/api backfill:proposal-labels          # report only
 *   pnpm --filter @vastu/api backfill:proposal-labels --yes    # do it
 */
async function main() {
  const apply = process.argv.includes('--yes');
  await mongoose.connect(env.MONGO_URI);
  const db = mongoose.connection.db!;
  const proposals = db.collection('proposals');
  const leads = db.collection('leads');

  let typed = 0;
  for (const p of await proposals.find({ productTypes: { $exists: false } }, { projection: { leadId: 1 } }).toArray()) {
    const lead: any = await leads.findOne({ _id: p.leadId }, { projection: { productsOfInterest: 1 } });
    typed++;
    if (apply) await proposals.updateOne({ _id: p._id }, { $set: { productTypes: lead?.productsOfInterest ?? [] } });
  }

  let won = 0;
  for (const lead of await leads.find({ status: 'WON' }, { projection: { statusChangedAt: 1 } }).toArray()) {
    const latest: any = await proposals.findOne(
      { leadId: lead._id, kind: 'FILES', status: 'SENT', sentAt: { $lte: lead['statusChangedAt'] } },
      { sort: { sentAt: -1 }, projection: { convertedAt: 1 } },
    );
    if (!latest || latest.convertedAt) continue;
    won++;
    if (apply) await proposals.updateOne({ _id: latest._id }, { $set: { convertedAt: lead['statusChangedAt'] } });
  }

  console.warn(
    `Database: ${mongoose.connection.name}\n` +
      `  proposals given types: ${typed}\n` +
      `  proposals marked won: ${won}\n` +
      (apply ? 'Done.' : 'Nothing was changed. Run with --yes to apply.'),
  );
  await mongoose.disconnect();
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
