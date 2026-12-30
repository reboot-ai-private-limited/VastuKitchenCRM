import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FakeAudit, FakeEngine, FakeMasters, FakeProducts, FakePurchase, FakeSales } from '../testing/fakes.js';
import { ProductService } from './products.usecases.js';
import { PurchaseService } from './purchase.usecases.js';
import { SalesService } from './sales.usecases.js';

const actor = { id: 'u1', role: 'ADMIN' };
const blank = { shortName: null, address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null } as const;

async function setup(opening = 10) {
  const masters = new FakeMasters();
  const wh = await masters.create({ ...blank, kind: 'warehouse', name: 'Main', shortName: 'MAIN' });
  const vendor = await masters.create({ ...blank, kind: 'vendor', name: 'Hettich' });
  const unit = await masters.create({ ...blank, kind: 'unit', name: 'Pieces', shortName: 'pcs' });
  const gst = await masters.create({ ...blank, kind: 'gst', name: 'GST 18%', percent: 18 });
  if (!wh.ok || !vendor.ok || !unit.ok || !gst.ok) throw new Error('setup');
  const rack = await masters.create({ ...blank, kind: 'location', name: 'Rack 1', warehouseId: wh.master.id, locationType: 'INTERNAL' });
  if (!rack.ok) throw new Error('setup');
  const audit = new FakeAudit();
  const engine = new FakeEngine();
  const users = { find: async (ids: string[]) => ids.map((id) => ({ id, name: 'Asha' })) };
  const now = () => new Date('2026-12-19T10:00:00Z');
  const products = new ProductService({
    products: new FakeProducts(), masters, engine, users, audit, now,
    storage: { rootFolder: 'root', imageUrls: () => ({ url: '', thumbUrl: '' }) } as unknown as StoragePort,
  });
  const p = await products.create(actor, {
    name: 'Hinge', categoryId: null, unitId: unit.master.id, gstId: gst.master.id, vendorId: null, minLevel: 0,
    salePrice: null, costPrice: null, image: null, openingLocationId: opening > 0 ? rack.master.id : null,
    variants: [{ code: 'H-1', brandId: null, size: null, color: null, dimension: null, salePrice: null, costPrice: null, image: null, openingQuantity: opening }],
  });
  const sales = new SalesService({ repo: new FakeSales(), masters, products, engine, users, audit, now });
  const deps = { repo: new FakePurchase(), masters, products, engine, users, audit, now, onStockArrived: (ids: string[]) => sales.allocate(ids) };
  const po = new PurchaseService(deps);
  return { sales, po, deps, engine, vendor: vendor.master.id, rack: rack.master.id, v: p.variants[0]!.id };
}
type T = Awaited<ReturnType<typeof setup>>;
const so = (t: T, quantity: number, extra = {}) => ({
  customer: { id: 'c1', name: 'Mehta', phone: null, address: null },
  projectId: null,
  deliveryDate: null,
  note: null,
  lines: [{ variantId: t.v, quantity, freeQuantity: 0, unitPrice: 100, discountPercent: 0, gstPercent: null, ...extra }],
});
const level = async (t: T) => (await t.engine.levels([t.v])).get(t.v)!;

describe('sales orders and deliveries', () => {
  it('keeps the product description on the sales line', async () => {
    const t = await setup();
    const order = await t.sales.create(actor, so(t, 2, { description: 'Matte finish' }));
    expect(order.lines[0]?.description).toBe('Matte finish');
  });

  it('hides a project delivery from teams that wait for payment, until it is cleared', async () => {
    const t = await setup();
    const repo = new FakeSales();
    let cleared = false;
    const sales = new SalesService({
      ...(t.sales as unknown as { d: ConstructorParameters<typeof SalesService>[0] }).d,
      repo,
      projects: {
        names: async () => [],
        find: async () => ({ customerId: 'c1' }),
        uncleared: async (ids: string[]) => (cleared ? [] : ids),
      },
    });
    const c = await sales.confirm(actor, (await sales.create(actor, { ...so(t, 2), projectId: 'p1' })).id);
    const id = c.deliveries[0]!.id;
    const page = { page: 1, pageSize: 20, sortOrder: 'desc' as const };
    expect((await sales.listDeliveries(page, true)).total).toBe(0);
    expect((await sales.listDeliveries(page)).total).toBe(1);
    await expect(sales.assertCleared(id)).rejects.toThrow(/not found/);
    expect((await sales.listDeliveries({ ...page, projectId: 'p2' })).total).toBe(0);
    expect((await sales.listDeliveries({ ...page, projectId: 'p1' })).total).toBe(1);
    cleared = true;
    expect((await sales.listDeliveries(page, true)).total).toBe(1);
    await expect(sales.assertCleared(id)).resolves.toBeUndefined();
  });

  it('before Dispatch, a delivery needs a reason, is flagged and reported', async () => {
    const t = await setup();
    let pending = true;
    const told: string[] = [];
    const sales = new SalesService({
      ...(t.sales as unknown as { d: ConstructorParameters<typeof SalesService>[0] }).d,
      projects: {
        names: async () => [{ id: 'p1', name: 'Mehta kitchen' }],
        find: async () => ({ customerId: 'c1' }),
        dispatchPending: async () => (pending ? { todoId: 't1', title: 'Dispatch' } : null),
        canSee: async (a) => a.id === actor.id,
        wentEarly: async (_a, projectId, what) => void told.push(`${projectId} ${what.reason}`),
      },
    });
    const c = await sales.confirm(actor, (await sales.create(actor, { ...so(t, 4), projectId: 'p1' })).id);
    const d = await sales.getDelivery(c.deliveries[0]!.id);
    expect(d.beforeDispatch).toBe(true);
    const send = (quantity: number, earlyReason?: string) =>
      sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, quantity }], ...(earlyReason ? { earlyReason } : {}) });
    await expect(send(1)).rejects.toThrow(/Mehta kitchen is not at Dispatch/);
    expect(await level(t)).toEqual({ onHand: 10, reserved: 4 });
    expect((await send(1, 'Site asked')).early).toMatchObject({ reason: 'Site asked', by: 'Asha' });
    expect(told).toEqual(['p1 Site asked']);

    const status = await sales.projectStatus(actor, 'p1');
    expect(status.outstanding).toBe(true);
    expect(status.orders[0]!.lines[0]).toMatchObject({ ordered: 4, delivered: 1, ready: 3 });
    expect(status.orders[0]!.early).toHaveLength(1);
    await expect(sales.projectStatus({ id: 'x', role: 'FACTORY' }, 'p1')).rejects.toThrow(/not found/);

    // Once the step is released nothing more is asked or flagged.
    pending = false;
    const rest = (await sales.listDeliveries({ page: 1, pageSize: 20, sortOrder: 'desc' })).items.find((x) => x.status === 'READY')!;
    expect(rest.beforeDispatch).toBe(false);
    const done = await sales.validateDelivery(actor, rest.id, { lines: [{ lineId: rest.lines[0]!.id, quantity: 3 }] });
    expect(done.early).toBeNull();
    expect((await sales.projectStatus(actor, 'p1')).outstanding).toBe(false);
  });

  it('a quotation promises nothing; totals include discount, free qty and GST', async () => {
    const t = await setup();
    const q = await t.sales.create(actor, so(t, 10, { freeQuantity: 2, discountPercent: 10 }));
    expect(q).toMatchObject({ number: 'SO/2026/0001', status: 'QUOTATION', subtotal: 800, discountAmount: 80, taxAmount: 130, total: 850 });
    expect(await level(t)).toEqual({ onHand: 10, reserved: 0 });
  });

  it('confirming sets stock aside and makes a ready delivery', async () => {
    const t = await setup();
    const c = await t.sales.confirm(actor, (await t.sales.create(actor, so(t, 4))).id);
    expect(c.status).toBe('CONFIRMED');
    expect(c.deliveries[0]).toMatchObject({ status: 'READY', availability: 'READY' });
    expect(await level(t)).toEqual({ onHand: 10, reserved: 4 });
    await expect(t.sales.update(actor, c.id, { note: 'x' })).rejects.toThrow(/Only a quotation/);
  });

  it('delivering takes stock out and closes the order', async () => {
    const t = await setup();
    const c = await t.sales.confirm(actor, (await t.sales.create(actor, so(t, 4))).id);
    const d = await t.sales.getDelivery(c.deliveries[0]!.id);
    await expect(t.sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, quantity: 5 }] })).rejects.toThrow(/set aside/);
    const done = await t.sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, quantity: 4 }] });
    expect(done.status).toBe('DONE');
    expect(await level(t)).toEqual({ onHand: 6, reserved: 0 });
    expect((await t.sales.get(c.id)).status).toBe('DELIVERED');
    await expect(t.sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, quantity: 4 }] })).rejects.toThrow(/already done/);
  });

  it('the same product on two lines (the second free at price 0): both are set aside and delivered', async () => {
    const t = await setup(10);
    const base = so(t, 4);
    const body = { ...base, lines: [base.lines[0]!, { ...base.lines[0]!, quantity: 2, unitPrice: 0 }] };
    const created = await t.sales.create(actor, body);
    expect(created.lines).toHaveLength(2);
    expect(created.total).toBe((await t.sales.create(actor, { ...body, lines: [base.lines[0]!] })).total); // the free line adds nothing
    const c = await t.sales.confirm(actor, created.id);
    expect(await level(t)).toEqual({ onHand: 10, reserved: 6 });
    const d = await t.sales.getDelivery(c.deliveries[0]!.id);
    await t.sales.validateDelivery(actor, d.id, { lines: d.lines.map((l) => ({ lineId: l.id, quantity: l.expected })) });
    const after = await t.sales.get(c.id);
    expect(after.status).toBe('DELIVERED');
    expect(after.lines.map((l) => l.deliveredQuantity)).toEqual([4, 2]);
    expect(await level(t)).toEqual({ onHand: 4, reserved: 0 });
  });

  it('goods bought for the order go straight to the customer and never sit on a shelf', async () => {
    const t = await setup(0);
    const direct = {
      describe: (id: string) => t.sales.directTarget(id),
      check: (id: string, l: { variantId: string; quantity: number }[]) => t.sales.checkDirect(id, l),
      locationId: () => t.sales.directLocationId(),
      deliver: (a: typeof actor, id: string, l: { productId: string; variantId: string; quantity: number }[], n: string, f: string) => t.sales.deliverDirect(a, id, l, n, f),
    };
    const po = new PurchaseService({ ...t.deps, direct });
    const order = await t.sales.confirm(actor, (await t.sales.create(actor, so(t, 5))).id);
    expect(order.deliveries[0]!.availability).toBe('WAITING');
    const lines = (q: number) => [{ variantId: t.v, quantity: q, unitPrice: 50 }];
    const base = { vendorId: t.vendor, expectedDate: null, note: null };
    // A purchase order that was not bought for a customer cannot go direct.
    const loose = await po.confirm(actor, (await po.create(actor, { ...base, lines: lines(5) })).id);
    const lr = await po.getReceipt(loose.receipts[0]!.id);
    await expect(po.validateReceipt(actor, lr.id, { direct: true, lines: [{ lineId: lr.lines[0]!.id, quantity: 5 }] })).rejects.toThrow(/not bought for a customer/);
    // One from the BOQ is linked to the order. More than the order lacks is refused.
    const linked = await po.confirm(actor, (await po.create(actor, { ...base, salesOrderId: order.id, lines: lines(8) }, { fromBoq: true })).id);
    expect(linked.directTo).toMatchObject({ salesOrderNumber: order.number, customerName: 'Mehta' });
    const rec = await po.getReceipt(linked.receipts[0]!.id);
    await expect(po.validateReceipt(actor, rec.id, { direct: true, lines: [{ lineId: rec.lines[0]!.id, quantity: 8 }] })).rejects.toThrow(/still needs/);
    const done = await po.validateReceipt(actor, rec.id, { direct: true, lines: [{ lineId: rec.lines[0]!.id, quantity: 5 }] });
    expect(done.location).toBe('Straight to the customer');
    const after = await t.sales.get(order.id);
    expect(after.status).toBe('DELIVERED');
    expect(after.lines[0]!.deliveredQuantity).toBe(5);
    expect(await level(t)).toEqual({ onHand: 0, reserved: 0 });
    // The vendor still owes 3, as a backorder receipt; the goods are accounted for in the order.
    expect((await po.get(linked.id)).lines[0]!.receivedQuantity).toBe(5);
  });

  it('a short stock order waits, and a purchase receipt fills it automatically', async () => {
    const t = await setup(3);
    const c = await t.sales.confirm(actor, (await t.sales.create(actor, so(t, 8))).id);
    expect(c.deliveries[0]!.availability).toBe('PARTIAL');
    expect(await level(t)).toEqual({ onHand: 3, reserved: 3 });
    const p = await t.po.confirm(actor, (await t.po.create(actor, { vendorId: t.vendor, expectedDate: null, note: null, lines: [{ variantId: t.v, quantity: 5, unitPrice: 50 }] })).id);
    const r = await t.po.getReceipt(p.receipts[0]!.id);
    await t.po.validateReceipt(actor, r.id, { locationId: t.rack, lines: [{ lineId: r.lines[0]!.id, quantity: 5 }] });
    expect((await t.sales.get(c.id)).deliveries[0]!.availability).toBe('READY');
    expect(await level(t)).toEqual({ onHand: 8, reserved: 8 });
  });

  it('a partial delivery leaves a backorder; cancelling gives stock back', async () => {
    const t = await setup(3);
    const c = await t.sales.confirm(actor, (await t.sales.create(actor, so(t, 8))).id);
    const d = await t.sales.getDelivery(c.deliveries[0]!.id);
    await t.sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, quantity: 3 }] });
    const after = await t.sales.get(c.id);
    expect(after.status).toBe('PARTLY_DELIVERED');
    expect(after.deliveries).toHaveLength(2);
    expect(await level(t)).toEqual({ onHand: 0, reserved: 0 });
    const cancelled = await t.sales.cancel(actor, c.id);
    expect(cancelled.status).toBe('CLOSED_SHORT');
    expect(cancelled.deliveredTotal).toBeLessThan(cancelled.total);
    expect(cancelled.deliveredTotal).toBeGreaterThan(0);
  });

  it('one stock cannot be promised twice', async () => {
    const t = await setup(5);
    const a = await t.sales.confirm(actor, (await t.sales.create(actor, so(t, 4))).id);
    const b = await t.sales.confirm(actor, (await t.sales.create(actor, so(t, 4))).id);
    expect(a.deliveries[0]!.availability).toBe('READY');
    expect(b.deliveries[0]!.availability).toBe('PARTIAL');
    expect(await level(t)).toEqual({ onHand: 5, reserved: 5 });
    await t.sales.cancel(actor, a.id);
    expect((await t.sales.get(b.id)).deliveries[0]!.availability).toBe('READY');
  });
});

describe('charges on orders', () => {
  const charges = [{ label: 'Installation', amount: 1000, gstPercent: 18 }, { label: 'Delivery', amount: 500, gstPercent: 0 }];

  it('adds charges to the total and counts them once something goes out', async () => {
    const t = await setup();
    const q = await t.sales.create(actor, { ...so(t, 2), charges });
    // 200 of goods + 36 GST, then 1500 of charges + 180 GST.
    expect(q).toMatchObject({ subtotal: 200, chargesAmount: 1500, taxAmount: 216, total: 1916, deliveredTotal: 0 });
    expect(q.charges[0]).toEqual({ label: 'Installation', amount: 1000, gstPercent: 18, tax: 180, total: 1180 });
    const c = await t.sales.confirm(actor, q.id);
    const d = await t.sales.getDelivery(c.deliveries[0]!.id);
    await t.sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, quantity: 1 }] });
    expect(await t.sales.get(q.id)).toMatchObject({ deliveredChargesAmount: 1500, deliveredTotal: 1798 });
  });

  it('keeps them on an edit that leaves them out, and clears them with an empty list', async () => {
    const t = await setup();
    const q = await t.sales.create(actor, { ...so(t, 1), charges });
    expect((await t.sales.update(actor, q.id, { note: 'x' })).charges).toHaveLength(2);
    expect(await t.sales.update(actor, q.id, { charges: [] })).toMatchObject({ charges: [], chargesAmount: 0, total: 118 });
  });

  it('are on a purchase order too', async () => {
    const t = await setup();
    const q = await t.po.create(actor, { vendorId: t.vendor, expectedDate: null, note: null, lines: [{ variantId: t.v, quantity: 2, unitPrice: 100 }], charges });
    expect(q).toMatchObject({ subtotal: 200, chargesAmount: 1500, taxAmount: 216, total: 1916, receivedTotal: 0 });
  });

  it('needs a customer record, on a new order and on an edit', async () => {
    const t = await setup();
    const typed = { id: null, name: 'Walk in', phone: null, address: null };
    await expect(t.sales.create(actor, { ...so(t, 1), customer: typed })).rejects.toMatchObject({ statusCode: 400 });
    const q = await t.sales.create(actor, so(t, 1));
    await expect(t.sales.update(actor, q.id, { customer: typed })).rejects.toMatchObject({ statusCode: 400 });
  });
});
