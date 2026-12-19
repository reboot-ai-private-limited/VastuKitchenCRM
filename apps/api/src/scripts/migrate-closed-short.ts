/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { env } from '@/config/env.js';

/**
 * ONE-OFF: a purchase or sales order that was closed with less than was ordered (part came, the rest
 * was cancelled) used to say "Received" / "Delivered". It now says "Partly received · closed" /
 * "Partly delivered · closed". This moves the old ones. Safe to run twice.
 * Dry run by default; nothing is written without `--apply`.
 *
 *   pnpm --filter @vastu/api migrate:closed-short
 *   pnpm --filter @vastu/api migrate:closed-short -- --apply
 */
export const isShort = (o: any, done: 'receivedQuantity' | 'deliveredQuantity'): boolean =>
  Array.isArray(o?.lines) && o.lines.some((l: any) => Number(l?.[done] ?? 0) < Number(l?.quantity ?? 0));

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  const db = mongoose.connection.db!;
  console.warn(`Database: ${mongoose.connection.name}  (${apply ? 'APPLY' : 'dry run'})`);
  for (const [collection, was, done] of [
    ['inventory_purchase_orders', 'RECEIVED', 'receivedQuantity'],
    ['inventory_sales_orders', 'DELIVERED', 'deliveredQuantity'],
  ] as const) {
    const c = db.collection(collection);
    const ids = (await c.find({ status: was }).toArray()).filter((o) => isShort(o, done)).map((o) => o._id);
    console.warn(`${collection}: ${ids.length} order(s) closed short`);
    if (apply && ids.length > 0) await c.updateMany({ _id: { $in: ids } }, { $set: { status: 'CLOSED_SHORT' } });
  }
  if (!apply) console.warn('\nDry run. Run again with --apply to write these changes.');
}

if (process.argv[1]?.includes('migrate-closed-short')) {
  main()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
