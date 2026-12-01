/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { env } from '@/config/env.js';

/**
 * ONE-OFF, DESTRUCTIVE: removes all pricing from brochures (the template documents), as the
 * client asked — brochures carry no prices; a Proposal's quoted amount does.
 *
 * For every brochure (kind ≠ FILES): items, subtotal, discount and total are cleared, and the
 * `pricingTable` and `paymentSchedule` blocks are taken out of its template snapshot. Saved brochure
 * TEMPLATES lose those blocks too. Cannot be undone.
 *
 *   pnpm --filter @vastu/api migrate:strip-brochure-pricing          # report only
 *   pnpm --filter @vastu/api migrate:strip-brochure-pricing --yes    # do it
 */
const PRICE_BLOCKS = ['pricingTable', 'paymentSchedule'];
const stripPages = (pages: any[] | undefined) =>
  (pages ?? []).map((p) => ({
    ...p,
    blocks: (p.blocks ?? []).filter((b: any) => !PRICE_BLOCKS.includes(b?.type)),
  }));
const hasPriceBlocks = (pages: any[] | undefined) =>
  (pages ?? []).some((p) => (p.blocks ?? []).some((b: any) => PRICE_BLOCKS.includes(b?.type)));

async function main() {
  const apply = process.argv.includes('--yes');
  await mongoose.connect(env.MONGO_URI);
  const db = mongoose.connection.db!;
  const proposals = db.collection('proposals');
  const templates = db.collection('proposaltemplates');

  const brochures = await proposals
    .find({ kind: { $ne: 'FILES' } }, { projection: { items: 1, total: 1, template: 1, number: 1 } })
    .toArray();
  const priced = brochures.filter(
    (b) => (b.items?.length ?? 0) > 0 || (b.total ?? 0) > 0 || hasPriceBlocks(b.template?.pages),
  );
  const tpl = await templates
    .find({}, { projection: { 'template.pages': 1, name: 1 } })
    .toArray();
  const pricedTpl = tpl.filter((t) => hasPriceBlocks(t.template?.pages));

  console.warn(
    `Database: ${mongoose.connection.name}\n` +
      `  brochures with pricing: ${priced.length} of ${brochures.length}\n` +
      `  brochure templates with price blocks: ${pricedTpl.length} of ${tpl.length}`,
  );
  if (!apply) {
    console.warn('\nReport only. Run again with --yes to remove the pricing (cannot be undone).');
    return;
  }
  for (const b of priced) {
    await proposals.updateOne(
      { _id: b._id },
      {
        $set: {
          items: [],
          subtotal: 0,
          discount: 0,
          total: 0,
          ...(b.template ? { 'template.pages': stripPages(b.template.pages) } : {}),
        },
      },
    );
  }
  for (const t of pricedTpl)
    await templates.updateOne(
      { _id: t._id },
      { $set: { 'template.pages': stripPages(t.template?.pages) } },
    );
  console.warn(`\nDone: ${priced.length} brochures and ${pricedTpl.length} templates cleaned.`);
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => void mongoose.disconnect());
