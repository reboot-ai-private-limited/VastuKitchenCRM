/**
 * Marks the orders a project BOQ made before orders remembered where they came from, and gives the
 * purchase orders that BOQ's customer and project.
 *
 * Dry run (default): prints what it would change. With `--apply`: changes it. Safe to run again.
 *
 *   pnpm --filter @vastu/api exec tsx src/scripts/backfill-order-source.ts [--apply]
 */
import mongoose, { Types } from 'mongoose';
import { env } from '@/config/env.js';

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  const db = mongoose.connection.db!;
  const boqs = db.collection('project_boq');
  const sos = db.collection('inventory_sales_orders');
  const pos = db.collection('inventory_purchase_orders');
  const projectOfSo = new Map<string, string>();
  const projectOfPo = new Map<string, string>();
  for (const b of await boqs.find({ orders: { $ne: null } }).toArray()) {
    const projectId = String(b['projectId']);
    if (b['orders']?.salesOrderId) projectOfSo.set(String(b['orders'].salesOrderId), projectId);
    for (const id of b['orders']?.purchaseOrderIds ?? []) projectOfPo.set(String(id), projectId);
  }
  // Orders cancelled and made again drop out of the BOQ; their purchase orders still point at the sales order.
  for (const p of await pos.find({ salesOrderId: { $ne: null } }).toArray()) {
    const so = await sos.findOne({ _id: new Types.ObjectId(String(p['salesOrderId'])) });
    if (!so) continue;
    projectOfSo.set(String(so._id), String(so['projectId']));
    projectOfPo.set(String(p._id), String(so['projectId']));
  }

  let changedSo = 0;
  let changedPo = 0;
  for (const id of projectOfSo.keys()) {
    const filter = { _id: new Types.ObjectId(id), source: { $ne: 'BOQ' } };
    if (!(await sos.findOne(filter))) continue;
    changedSo += 1;
    if (apply) await sos.updateOne(filter, { $set: { source: 'BOQ' } });
  }
  for (const [id, projectId] of projectOfPo) {
    const po = await pos.findOne({ _id: new Types.ObjectId(id) });
    if (!po || (po['source'] === 'BOQ' && po['projectId'])) continue;
    const so = po['salesOrderId'] ? await sos.findOne({ _id: new Types.ObjectId(String(po['salesOrderId'])) }) : null;
    const c = so?.['customer'];
    changedPo += 1;
    if (apply)
      await pos.updateOne(
        { _id: po._id },
        { $set: { source: 'BOQ', projectId, ...(c?.id ? { customer: { id: c.id, name: c.name, phone: c.phone ?? null } } : {}) } },
      );
  }
  console.warn(`${apply ? 'Changed' : 'Would change'}: ${changedSo} sales orders, ${changedPo} purchase orders.`);
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
