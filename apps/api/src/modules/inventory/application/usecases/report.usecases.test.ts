import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FakeAudit, FakeEngine, FakeMasters, FakeProducts, FakePurchase, FakeSales, FakeTransfers } from '../testing/fakes.js';
import { ProductService } from './products.usecases.js';
import { PurchaseService } from './purchase.usecases.js';
import { rangeOf, ReportService } from './report.usecases.js';
import { SalesService } from './sales.usecases.js';
import { TransferService } from './transfers.usecases.js';

const actor = { id: 'u1', role: 'ADMIN' };
const blank = { shortName: null, address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null } as const;
const NOW = new Date('2026-12-19T10:00:00Z');

async function setup() {
  const masters = new FakeMasters();
  const wh = await masters.create({ ...blank, kind: 'warehouse', name: 'Main', shortName: 'MAIN' });
  const vendor = await masters.create({ ...blank, kind: 'vendor', name: 'Hettich' });
  const unit = await masters.create({ ...blank, kind: 'unit', name: 'Pieces', shortName: 'pcs' });
  const gst = await masters.create({ ...blank, kind: 'gst', name: 'GST 18%', percent: 18 });
  if (!wh.ok || !vendor.ok || !unit.ok || !gst.ok) throw new Error('setup');
  const r1 = await masters.create({ ...blank, kind: 'location', name: 'Rack 1', warehouseId: wh.master.id, locationType: 'INTERNAL' });
  const r2 = await masters.create({ ...blank, kind: 'location', name: 'Rack 2', warehouseId: wh.master.id, locationType: 'INTERNAL' });
  if (!r1.ok || !r2.ok) throw new Error('setup');
  const audit = new FakeAudit();
  const engine = new FakeEngine();
  const users = { find: async (ids: string[]) => ids.map((id) => ({ id, name: 'Asha' })) };
  const now = () => NOW;
  const products = new ProductService({ products: new FakeProducts(), masters, engine, users, audit, now, storage: { rootFolder: 'root', imageUrls: () => ({ url: '', thumbUrl: '' }) } as unknown as StoragePort });
  const p = await products.create(actor, {
    name: 'Hinge', categoryId: null, unitId: unit.master.id, gstId: gst.master.id, vendorId: null, minLevel: 10,
    salePrice: null, costPrice: null, image: null, openingLocationId: r1.master.id,
    variants: [{ code: 'H-1', brandId: null, size: null, color: null, dimension: null, salePrice: null, costPrice: null, image: null, openingQuantity: 20 }],
  });
  const purchaseRepo = new FakePurchase();
  const salesRepo = new FakeSales();
  const sales = new SalesService({ repo: salesRepo, masters, products, engine, users, audit, now });
  const po = new PurchaseService({ repo: purchaseRepo, masters, products, engine, users, audit, now, onStockArrived: (ids) => sales.allocate(ids) });
  const transfers = new TransferService({ repo: new FakeTransfers(), products, engine, users, audit, now });
  const report = new ReportService({ products, engine, purchase: purchaseRepo, sales: salesRepo, now });
  return { sales, po, transfers, report, engine, vendor: vendor.master.id, r1: r1.master.id, r2: r2.master.id, v: p.variants[0]!.id, productId: p.id };
}
const q = { period: 'day' as const, includeDrafts: false, page: 1, pageSize: 20 };
const cust = { id: null, name: 'Mehta', phone: null, address: null };

describe('stock report', () => {
  it('uses Indian days; a week runs Monday to Sunday; a month is the calendar month', () => {
    const d = rangeOf({ period: 'day', date: '2026-12-19' }, NOW);
    expect(d.from.toISOString()).toBe('2026-12-18T18:30:00.000Z');
    expect(d.to.toISOString()).toBe('2026-12-19T18:30:00.000Z');
    const w = rangeOf({ period: 'week', date: '2026-12-19' }, NOW); // a Saturday
    expect(w.from.toISOString()).toBe('2026-12-13T18:30:00.000Z'); // Monday 14th, 00:00 IST
    expect(w.to.toISOString()).toBe('2026-12-20T18:30:00.000Z');
    const m = rangeOf({ period: 'month', date: '2026-12-19' }, NOW);
    expect(m.from.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(m.to.toISOString()).toBe('2026-12-31T18:30:00.000Z');
    expect(() => rangeOf({ period: 'custom', from: '2026-12-05', to: '2026-12-01' }, NOW)).toThrow();
  });

  it('shows on hand, free, incoming, outgoing and forecast; drafts only when asked', async () => {
    const t = await setup();
    await t.sales.confirm(actor, (await t.sales.create(actor, { customer: cust, projectId: null, deliveryDate: null, note: null, lines: [{ variantId: t.v, quantity: 12, freeQuantity: 0, unitPrice: 100, discountPercent: 0, gstPercent: null }] })).id);
    await t.po.confirm(actor, (await t.po.create(actor, { vendorId: t.vendor, expectedDate: null, note: null, lines: [{ variantId: t.v, quantity: 5, unitPrice: 50 }] })).id);
    await t.sales.create(actor, { customer: cust, projectId: null, deliveryDate: null, note: null, lines: [{ variantId: t.v, quantity: 3, freeQuantity: 0, unitPrice: 100, discountPercent: 0, gstPercent: null }] });
    const a = (await t.report.run(q)).items[0]!;
    expect(a).toMatchObject({ onHand: 20, reserved: 12, free: 8, incoming: 5, outgoing: 12, forecast: 13, suggestedOrder: 0 });
    const b = (await t.report.run({ ...q, includeDrafts: true })).items[0]!;
    expect(b).toMatchObject({ outgoing: 15, forecast: 10 });
  });

  it('opening + in − out = closing for the day, from the move ledger', async () => {
    const t = await setup();
    const r = (await t.report.run({ ...q, date: '2026-12-19' })).items[0]!;
    expect(r).toMatchObject({ opening: 0, in: 20, out: 0, closing: 20 });
    const earlier = (await t.report.run({ ...q, date: '2026-12-10' })).items[0]!;
    expect(earlier).toMatchObject({ opening: 0, in: 0, out: 0, closing: 0 });
    const later = (await t.report.run({ ...q, date: '2026-12-25' })).items[0]!;
    expect(later).toMatchObject({ opening: 20, in: 0, out: 0, closing: 20 });
  });
});

describe('internal transfers', () => {
  it('moves free stock between locations without changing the total', async () => {
    const t = await setup();
    const done = await t.transfers.create(actor, { fromLocationId: t.r1, toLocationId: t.r2, note: null, lines: [{ variantId: t.v, quantity: 6 }] });
    expect(done).toMatchObject({ number: 'INT/2026/0001', from: 'MAIN/Rack 1', to: 'MAIN/Rack 2' });
    const rows = await t.engine.quants([t.v]);
    expect(rows.find((r) => r.locationId === t.r2)?.qty).toBe(6);
    expect((await t.engine.levels([t.v])).get(t.v)?.onHand).toBe(20);
    const r = (await t.report.run(q)).items[0]!;
    expect(r).toMatchObject({ in: 20, out: 0 }); // a move between racks is neither in nor out
  });

  it('cannot move stock that is set aside for a delivery', async () => {
    const t = await setup();
    await t.sales.confirm(actor, (await t.sales.create(actor, { customer: cust, projectId: null, deliveryDate: null, note: null, lines: [{ variantId: t.v, quantity: 18, freeQuantity: 0, unitPrice: 100, discountPercent: 0, gstPercent: null }] })).id);
    await expect(t.transfers.create(actor, { fromLocationId: t.r1, toLocationId: t.r2, note: null, lines: [{ variantId: t.v, quantity: 5 }] })).rejects.toThrow(/free to move/);
  });
});
