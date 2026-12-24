import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { Move } from '../../domain/product.entity.js';
import { monthOf } from '../../domain/register.js';
import { FakeAudit, FakeEngine, FakeMasters, FakeProducts, FakePurchase, FakeSales, FakeTransfers } from '../testing/fakes.js';
import { ProductService } from './products.usecases.js';
import { PurchaseService } from './purchase.usecases.js';
import { rangeOf, ReportService } from './report.usecases.js';
import { SalesService } from './sales.usecases.js';
import { TransferService } from './transfers.usecases.js';

const actor = { id: 'u1', role: 'ADMIN' };
const blank = { shortName: null, address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null } as const;
const NOW = new Date('2026-12-19T10:00:00Z');

async function setup(standalone = true) {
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
  const sales = new SalesService({ repo: salesRepo, masters, products, engine, users, audit, now, allowStandalone: async () => standalone });
  const po = new PurchaseService({ repo: purchaseRepo, masters, products, engine, users, audit, now, allowStandalone: async () => standalone, onStockArrived: (ids) => sales.allocate(ids) });
  const transfers = new TransferService({ repo: new FakeTransfers(), products, engine, users, audit, now });
  const report = new ReportService({ products, engine, masters, purchase: purchaseRepo, sales: salesRepo, now });
  return { products, masters, sales, po, transfers, report, engine, vendor: vendor.master.id, r1: r1.master.id, r2: r2.master.id, v: p.variants[0]!.id, productId: p.id };
}
const q = { includeDrafts: false, page: 1, pageSize: 20 };
const engineOnly = { purchase: new FakePurchase(), sales: new FakeSales() };
const cust = { id: 'c1', name: 'Mehta', phone: null, address: null };

describe('stock report', () => {
  it('filters to what was damaged in the period', async () => {
    const t = await setup();
    const damaged = async () => new Map([[t.v, { units: 2, pieces: 0 }]]);
    const report = new ReportService({ ...engineOnly, products: t.products, engine: t.engine, masters: t.masters, now: () => NOW, damaged });
    const out = await report.run({ ...q, movement: 'damaged' });
    expect(out.items.map((r) => r.damaged)).toEqual([2]);
    expect((await t.report.run({ ...q, movement: 'damaged' })).total).toBe(0);
  });

  it('uses Indian days: one day, or a range with both ends included', () => {
    const d = rangeOf({ from: '2026-12-19' }, NOW);
    expect(d.from.toISOString()).toBe('2026-12-18T18:30:00.000Z');
    expect(d.to.toISOString()).toBe('2026-12-19T18:30:00.000Z');
    expect(d.label).toBe('19 Dec 2026');
    expect(rangeOf({}, NOW).label).toBe('19 Dec 2026'); // today
    const r = rangeOf({ from: '2026-12-01', to: '2026-12-19' }, NOW);
    expect(r.from.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(r.to.toISOString()).toBe('2026-12-19T18:30:00.000Z');
    expect(r.label).toBe('1 Dec 2026 – 19 Dec 2026');
    expect(rangeOf({ from: '2026-12-05', to: '2026-12-05' }, NOW).label).toBe('5 Dec 2026');
  });

  it('refuses an end before the start, and more than a year', () => {
    expect(() => rangeOf({ from: '2026-12-05', to: '2026-12-01' }, NOW)).toThrow();
    expect(() => rangeOf({ from: '2025-01-01', to: '2026-12-01' }, NOW)).toThrow(/year/);
    expect(() => rangeOf({ from: '2026-01-01', to: '2026-12-31' }, NOW)).not.toThrow();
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

  it('sorts by what moved and filters to only in or only out, before paging', async () => {
    const t = await setup();
    const bolt = await t.products.create(actor, {
      name: 'Bolt', categoryId: null, unitId: (await t.products.get(t.productId)).unitId!, gstId: null, vendorId: null, minLevel: 0,
      salePrice: null, costPrice: null, image: null, openingLocationId: t.r1,
      variants: [{ code: 'B-1', brandId: null, size: null, color: null, dimension: null, salePrice: null, costPrice: null, image: null, openingQuantity: 50 }],
    });
    expect((await t.report.run({ ...q, sort: 'mostIn', pageSize: 1 })).items.map((r) => r.code)).toEqual(['B-1']);
    expect((await t.report.run({ ...q, sort: 'mostIn', pageSize: 1, page: 2 }))).toMatchObject({ total: 2, totalPages: 2, items: [{ code: 'H-1' }] });
    expect((await t.report.run({ ...q, movement: 'onlyIn' })).total).toBe(2);
    expect((await t.report.run({ ...q, movement: 'onlyOut' }))).toMatchObject({ total: 0, items: [] });
    expect(bolt.variants).toHaveLength(1);
  });

  it('opening + in − out = closing for the day, from the move ledger', async () => {
    const t = await setup();
    const r = (await t.report.run({ ...q, from: '2026-12-19' })).items[0]!;
    expect(r).toMatchObject({ opening: 0, in: 20, out: 0, closing: 20 });
    const earlier = (await t.report.run({ ...q, from: '2026-12-10' })).items[0]!;
    expect(earlier).toMatchObject({ opening: 0, in: 0, out: 0, closing: 0 });
    const later = (await t.report.run({ ...q, from: '2026-12-25' })).items[0]!;
    expect(later).toMatchObject({ opening: 20, in: 0, out: 0, closing: 20 });
  });
});

describe('standalone orders (a Settings switch)', () => {
  it('when off, a quotation by hand is refused but one from a project BOQ is allowed', async () => {
    const t = await setup(false);
    const so = { customer: cust, projectId: null, deliveryDate: null, note: null, lines: [{ variantId: t.v, quantity: 1, freeQuantity: 0, unitPrice: 100, discountPercent: 0, gstPercent: null }] };
    const po = { vendorId: t.vendor, expectedDate: null, note: null, lines: [{ variantId: t.v, quantity: 1, unitPrice: 50 }] };
    await expect(t.sales.create(actor, so)).rejects.toThrow(/project BOQ/);
    await expect(t.po.create(actor, po)).rejects.toThrow(/project BOQ/);
    await expect(t.sales.create(actor, so, { fromBoq: true })).resolves.toBeDefined();
    await expect(t.po.create(actor, po, { fromBoq: true })).resolves.toBeDefined();
    const on = await setup(true);
    await expect(on.sales.create(actor, so)).resolves.toBeDefined();
  });
});

describe('picking products for a move', () => {
  it('offers only what has free stock in the chosen location, with how much', async () => {
    const t = await setup();
    const at1 = await t.products.catalog(undefined, 20, t.r1);
    expect(at1.map((x) => [x.code, x.atLocation])).toEqual([['H-1', 20]]);
    expect(await t.products.catalog(undefined, 20, t.r2)).toEqual([]);
    expect(await t.products.catalog('hing', 20, t.r1)).toHaveLength(1);
    expect(await t.products.catalog('zzz', 20, t.r1)).toEqual([]);
    // Promised stock cannot move: it is not offered.
    await t.sales.confirm(actor, (await t.sales.create(actor, { customer: { id: 'c1', name: 'M', phone: null, address: null }, projectId: null, deliveryDate: null, note: null, lines: [{ variantId: t.v, quantity: 12, freeQuantity: 0, unitPrice: 100, discountPercent: 0, gstPercent: null }] })).id);
    expect((await t.products.catalog(undefined, 20, t.r1))[0]!.atLocation).toBe(8);
    // Without a location, everything is offered and no location quantity is shown.
    expect((await t.products.catalog(undefined, 20))[0]!.atLocation).toBeNull();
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

describe('monthly register', () => {
  const move = { productId: 'p', variantId: 'v', balanceAfter: 0, note: null, byId: null };
  const came = (id: string, type: 'OPENING' | 'RECEIPT', qty: number, at: string) => ({ ...move, id, type, qty, fromLocationId: null, toLocationId: 'r1', at: new Date(at) });
  const went = (id: string, qty: number, at: string) => ({ ...move, id, type: 'MANUAL_OUT' as const, qty, fromLocationId: 'r1', toLocationId: null, at: new Date(at) });

  it('splits a month into Indian days and leaves rack moves out', () => {
    const moves: Move[] = [
      came('1', 'OPENING', 20, '2026-11-02T05:00:00Z'),
      // 11:30 at night in UTC is already the 4th in India.
      went('2', 5, '2026-11-03T23:30:00Z'),
      came('3', 'RECEIPT', 8, '2026-11-10T05:00:00Z'),
      { ...went('4', 3, '2026-11-11T05:00:00Z'), type: 'TRANSFER' as const, toLocationId: 'r2' },
      went('5', 2, '2026-12-05T05:00:00Z'),
    ];
    const m = monthOf(21, moves, new Date('2026-11-30T18:30:00Z'));
    expect(m.opening).toBe(20);
    expect(m.less[3]).toBe(5);
    expect(m.add[9]).toBe(8);
    expect(m.less.reduce((a, b) => a + b)).toBe(5);
    expect(m.add.reduce((a, b) => a + b)).toBe(8);
  });

  it('lists every variant with its rack, and refuses a month not started', async () => {
    const { report } = await setup();
    const { rows } = await report.register('2026-12');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ item: 'Hinge', article: 'H-1', location: 'Rack 1', opening: 20 });
    await expect(report.register('2027-01')).rejects.toThrow('not started');
  });
});
