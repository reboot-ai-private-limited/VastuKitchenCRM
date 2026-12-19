/* eslint-disable @typescript-eslint/no-explicit-any, no-console */
import mongoose from 'mongoose';
import { env } from '@/config/env.js';
import { MasterModel } from '@/modules/inventory/infrastructure/master.schema.js';
import {
  MoveModel,
  ProductModel,
  QuantModel,
} from '@/modules/inventory/infrastructure/product.schema.js';

/**
 * ONE-OFF: moves the old Stocks items into Inventory. Each `stock_items` row becomes a Product with
 * one variant, its quantity becomes one OPENING move in the first rack (a "Main store / Stock" is
 * made if there is none), and its category and unit become masters. The old movement history is
 * copied across as manual moves so nothing is lost. Safe to run again: items already moved (same
 * `legacyItemId`) are skipped. Old collections are left untouched.
 *
 *   pnpm --filter @vastu/api migrate:stock-to-inventory          # report only
 *   pnpm --filter @vastu/api migrate:stock-to-inventory --yes    # do it
 */
const mkMaster = (over: Record<string, unknown>) => ({
  shortName: null,
  address: null,
  percent: null,
  gstin: null,
  phone: null,
  warehouseId: null,
  locationType: null,
  archived: false,
  ...over,
});

async function ensureLocation(): Promise<string> {
  const existing = await MasterModel.findOne({ kind: 'location', archived: false }).sort({ name: 1 });
  if (existing) return String(existing._id);
  const wh =
    (await MasterModel.findOne({ kind: 'warehouse', key: '|main store' })) ??
    (await MasterModel.create(
      mkMaster({ kind: 'warehouse', name: 'Main store', key: '|main store', shortName: 'MAIN' }),
    ));
  const whId = String(wh._id);
  const loc = await MasterModel.create(
    mkMaster({ kind: 'location', name: 'Stock', key: `${whId}|stock`, warehouseId: whId, locationType: 'INTERNAL' }),
  );
  return String(loc._id);
}

async function main() {
  const apply = process.argv.includes('--yes');
  await mongoose.connect(env.MONGO_URI);
  const db = mongoose.connection.db!;
  const items = await db.collection('stock_items').find({}).toArray();
  const done = new Set(
    (await ProductModel.find({ legacyItemId: { $exists: true } } as any).lean()).map((p: any) => p.legacyItemId),
  );
  const todo = items.filter((i) => !done.has(String(i._id)));
  console.log(`${items.length} old items, ${todo.length} to move${apply ? '' : ' (report only; pass --yes)'}`);
  if (!apply || todo.length === 0) return;

  const locationId = await ensureLocation();
  const units = await MasterModel.find({ kind: 'unit' }).lean();
  const unitOf = (short: string) => units.find((u) => u.shortName === short) ?? units[0];

  for (const item of todo) {
    let categoryId: string | null = null;
    if (item.category) {
      const key = `|${String(item.category).trim().toLowerCase()}`;
      const cat =
        (await MasterModel.findOne({ kind: 'category', key })) ??
        (await MasterModel.create(mkMaster({ kind: 'category', name: String(item.category).trim(), key })));
      categoryId = String(cat._id);
    }
    const stem = String(item.name).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'ITEM';
    let code = `${stem}-${String(item._id).slice(-4).toUpperCase()}`;
    while (await ProductModel.exists({ 'variants.code': code })) code += 'X';
    const product = await ProductModel.create({
      name: item.name,
      categoryId,
      unitId: unitOf(item.unit)?._id ? String(unitOf(item.unit)!._id) : null,
      gstId: null,
      vendorId: null,
      minLevel: item.minLevel ?? 0,
      salePrice: item.rate ?? null,
      costPrice: null,
      archived: !!item.archived,
      variants: [{ code, archived: false }],
      legacyItemId: String(item._id),
    } as any);
    const variantId = String(product.variants[0]!._id);
    const qty = Math.max(0, Number(item.quantity) || 0);
    if (qty > 0) {
      await QuantModel.create({ variantId, locationId, qty });
    }
    // History: the old ledger, oldest first, as manual moves (the balance is the old one).
    const history = await db
      .collection('stock_movements')
      .find({ itemId: item._id })
      .sort({ createdAt: 1 })
      .toArray();
    for (const m of history) {
      const signed = m.type === 'ADJUST' ? Number(m.quantity) : m.type === 'OUT' ? -m.quantity : m.quantity;
      await MoveModel.create({
        productId: String(product._id),
        variantId,
        type: m.type === 'ADJUST' ? 'COUNT' : m.type === 'OUT' ? 'MANUAL_OUT' : 'MANUAL_IN',
        qty: Math.abs(signed),
        fromLocationId: signed < 0 ? locationId : null,
        toLocationId: signed > 0 ? locationId : null,
        balanceAfter: m.balanceAfter,
        note: m.note ?? 'Moved from the old Stocks list',
        byId: m.byId ? String(m.byId) : null,
        at: m.createdAt,
        requestId: null,
      });
    }
    console.log(`  ${item.name} → ${code} (${qty})`);
  }
  console.log('Done. The old stock_items / stock_movements collections were left as they are.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
