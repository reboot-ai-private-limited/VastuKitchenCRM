import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FakeAudit, FakeEngine, FakeMasters, FakeProducts, FakePurchase, FakeReturns, FakeSales } from '../testing/fakes.js';
import { ProductService } from './products.usecases.js';
import { PurchaseService } from './purchase.usecases.js';
import { ReturnService } from './returns.usecases.js';
import { SalesService } from './sales.usecases.js';

const actor = { id: 'u1', role: 'ADMIN' };
const blank = { shortName: null, address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null } as const;

async function setup(opening = 0) {
  const masters = new FakeMasters();
  const make = async (input: Parameters<FakeMasters['create']>[0]) => {
    const r = await masters.create(input);
    if (!r.ok) throw new Error('setup');
    return r.master;
  };
  const wh = await make({ ...blank, kind: 'warehouse', name: 'Main', shortName: 'MAIN' });
  const vendor = await make({ ...blank, kind: 'vendor', name: 'Hettich' });
  const unit = await make({ ...blank, kind: 'unit', name: 'Pieces', shortName: 'pcs' });
  const gst = await make({ ...blank, kind: 'gst', name: 'GST 18%', percent: 18 });
  const rack = await make({ ...blank, kind: 'location', name: 'Rack 1', warehouseId: wh.id, locationType: 'INTERNAL' });
  const audit = new FakeAudit();
  const engine = new FakeEngine();
  const users = { find: async (ids: string[]) => ids.map((id) => ({ id, name: 'Asha' })) };
  const now = () => new Date('2026-12-23T10:00:00Z');
  const products = new ProductService({
    products: new FakeProducts(), masters, engine, users, audit, now,
    storage: { rootFolder: 'root', imageUrls: () => ({ url: '', thumbUrl: '' }) } as unknown as StoragePort,
  });
  const p = await products.create(actor, {
    name: 'Hinge', categoryId: null, unitId: unit.id, gstId: gst.id, vendorId: null, minLevel: 0,
    salePrice: null, costPrice: null, image: null, openingLocationId: opening > 0 ? rack.id : null,
    variants: [{ code: 'H-1', brandId: null, size: null, color: null, dimension: null, salePrice: null, costPrice: null, image: null, openingQuantity: opening }],
  });
  const salesRepo = new FakeSales();
  const purchaseRepo = new FakePurchase();
  const sales = new SalesService({ repo: salesRepo, masters, products, engine, users, audit, now });
  const purchase = new PurchaseService({ repo: purchaseRepo, masters, products, engine, users, audit, now, onStockArrived: (ids) => sales.allocate(ids) });
  const repo = new FakeReturns();
  const returns = new ReturnService({ repo, salesRepo, purchaseRepo, sales, purchase, masters, products, engine, users, audit, now });
  const v = p.variants[0]!.id;
  const level = async () => (await engine.levels([v])).get(v) ?? { onHand: 0, reserved: 0 };
  return { sales, purchase, returns, repo, audit, engine, level, vendor: vendor.id, rack: rack.id, v };
}
type T = Awaited<ReturnType<typeof setup>>;

/** Buys and receives `bought`, then sells and delivers `sent` of it. */
async function shipped(t: T, bought = 20, sent = 20) {
  const po = await t.purchase.create(actor, {
    vendorId: t.vendor, expectedDate: null, note: null, lines: [{ variantId: t.v, quantity: bought, unitPrice: 50, gstPercent: null }],
  } as never);
  await t.purchase.confirm(actor, po.id);
  const { items } = await t.purchase.listReceipts({ page: 1, pageSize: 20 } as never);
  const receipt = items[0]!;
  await t.purchase.validateReceipt(actor, receipt.id, { locationId: t.rack, lines: [{ lineId: receipt.lines[0]!.id, quantity: bought }] });
  const so = await t.sales.create(actor, {
    customer: { id: 'c1', name: 'Mehta', phone: null, address: null }, projectId: null, deliveryDate: null, note: null,
    lines: [{ variantId: t.v, quantity: sent, freeQuantity: 0, unitPrice: 100, discountPercent: 0, gstPercent: null }],
  });
  const c = await t.sales.confirm(actor, so.id);
  const delivery = await t.sales.getDelivery(c.deliveries[0]!.id);
  await t.sales.validateDelivery(actor, delivery.id, { lines: [{ lineId: delivery.lines[0]!.id, quantity: sent }] });
  return { po: po.id, so: so.id };
}

const body = (t: T, kind: 'CUSTOMER' | 'VENDOR', orderId: string, quantity: number, extra: Record<string, unknown> = {}, line: Record<string, unknown> = {}) => ({
  kind, orderId, reason: null, expectReplacement: false,
  lines: [{ variantId: t.v, quantity, damaged: 0, locationId: t.rack, ...line }],
  ...extra,
});

describe('customer returns', () => {
  it('puts unused goods back into stock and caps at what was delivered', async () => {
    const t = await setup();
    const { so } = await shipped(t);
    expect((await t.level()).onHand).toBe(0);
    const r = await t.returns.create(actor, body(t, 'CUSTOMER', so, 1));
    expect(r).toMatchObject({ number: 'CRET/2026/0001', status: 'DONE', partyName: 'Mehta' });
    expect((await t.level()).onHand).toBe(1);
    expect((await t.returns.returnable('CUSTOMER', so)).lines[0]).toMatchObject({ shipped: 20, returned: 1, returnable: 19 });
    await expect(t.returns.create(actor, body(t, 'CUSTOMER', so, 20))).rejects.toThrow(/Only 19/);
    expect(t.audit.lines.at(-1)).toMatchObject({ action: 'stock_return.create', entityLabel: 'CRET/2026/0001' });
  });

  it('records damaged pieces without adding them to stock', async () => {
    const t = await setup();
    const { so } = await shipped(t);
    await t.returns.create(actor, body(t, 'CUSTOMER', so, 3, {}, { damaged: 2 }));
    expect((await t.level()).onHand).toBe(1);
    expect((await t.returns.returnable('CUSTOMER', so)).lines[0]!.returnable).toBe(17);
  });

  it('a replacement opens a new delivery, and sending it leaves the returnable right', async () => {
    const t = await setup(5);
    const { so } = await shipped(t);
    const r = await t.returns.create(actor, body(t, 'CUSTOMER', so, 2, { expectReplacement: true }));
    expect(r.replacementNumber).toMatch(/^DLV/);
    let order = await t.sales.get(so);
    expect(order).toMatchObject({ status: 'PARTLY_DELIVERED' });
    expect(order.lines[0]!.deliveredQuantity).toBe(18);
    const open = order.deliveries.find((d) => d.status === 'READY')!;
    const delivery = await t.sales.getDelivery(open.id);
    await t.sales.validateDelivery(actor, delivery.id, { lines: [{ lineId: delivery.lines[0]!.id, quantity: 2 }] });
    order = await t.sales.get(so);
    expect(order.lines[0]!.deliveredQuantity).toBe(20);
    expect((await t.returns.returnable('CUSTOMER', so)).lines[0]).toMatchObject({ shipped: 22, returned: 2, returnable: 20 });
    await expect(t.returns.cancel(actor, r.id)).rejects.toThrow(/already sent/);
    expect(t.repo.rows[0]!.status).toBe('DONE');
  });

  it('cancelling takes the stock out again and drops the waiting replacement', async () => {
    const t = await setup();
    const { so } = await shipped(t);
    const r = await t.returns.create(actor, body(t, 'CUSTOMER', so, 2, { expectReplacement: true }));
    const gone = await t.returns.cancel(actor, r.id);
    expect(gone.status).toBe('CANCELLED');
    expect(await t.level()).toEqual({ onHand: 0, reserved: 0 });
    const order = await t.sales.get(so);
    expect(order.status).toBe('DELIVERED');
    expect(order.lines[0]!.deliveredQuantity).toBe(20);
    await expect(t.returns.cancel(actor, r.id)).rejects.toThrow(/already cancelled/);
    expect(t.audit.lines.at(-1)).toMatchObject({ action: 'stock_return.cancel' });
  });

  it('the same request saved twice returns once', async () => {
    const t = await setup();
    const { so } = await shipped(t);
    const one = await t.returns.create(actor, body(t, 'CUSTOMER', so, 1, { requestId: 'request-0001' }));
    const two = await t.returns.create(actor, body(t, 'CUSTOMER', so, 1, { requestId: 'request-0001' }));
    expect(two.id).toBe(one.id);
    expect((await t.level()).onHand).toBe(1);
  });
});

describe('vendor returns', () => {
  it('takes free stock off the rack, never what is not there', async () => {
    const t = await setup();
    const { po } = await shipped(t, 20, 15);
    expect((await t.returns.returnable('VENDOR', po)).lines[0]).toMatchObject({ shipped: 20, returnable: 20, racks: [{ free: 5 }] });
    await expect(t.returns.create(actor, body(t, 'VENDOR', po, 6))).rejects.toThrow(/Only 5/);
    await t.returns.create(actor, body(t, 'VENDOR', po, 5));
    expect((await t.level()).onHand).toBe(0);
    expect((await t.returns.returnable('VENDOR', po)).lines[0]!.returnable).toBe(15);
  });

  it('a replacement waits as a new receipt on the same order; cancelling puts all back', async () => {
    const t = await setup();
    const { po } = await shipped(t, 20, 15);
    const r = await t.returns.create(actor, body(t, 'VENDOR', po, 2, { expectReplacement: true }));
    expect(r.replacementNumber).toMatch(/^RCPT/);
    expect(await t.purchase.get(po)).toMatchObject({ status: 'PARTLY_RECEIVED' });
    await t.returns.cancel(actor, r.id);
    const order = await t.purchase.get(po);
    expect(order.status).toBe('RECEIVED');
    expect(order.lines[0]!.receivedQuantity).toBe(20);
    expect((await t.level()).onHand).toBe(5);
  });
});

describe('receipt and delivery filters', () => {
  it('narrows by vendor or customer, product and search text', async () => {
    const t = await setup();
    await shipped(t);
    const page = { page: 1, pageSize: 20, sortOrder: 'desc' as const };
    expect((await t.purchase.listReceipts({ ...page, partyId: t.vendor })).total).toBe(1);
    expect((await t.purchase.listReceipts({ ...page, partyId: 'other' })).total).toBe(0);
    expect((await t.purchase.listReceipts({ ...page, search: 'hettich' })).total).toBe(1);
    expect((await t.purchase.listReceipts({ ...page, search: 'PO/2026/0001' })).total).toBe(1);
    expect((await t.sales.listDeliveries({ ...page, search: 'so/2026/0001' })).total).toBe(1);
    expect((await t.sales.listDeliveries({ ...page, partyId: 'c1', variantId: t.v })).total).toBe(1);
    expect((await t.sales.listDeliveries({ ...page, search: 'mehta' })).total).toBe(1);
    expect((await t.sales.listDeliveries({ ...page, search: 'nobody' })).total).toBe(0);
    expect((await t.sales.deliveryFilters()).parties).toEqual([{ id: 'c1', name: 'Mehta' }]);
    expect((await t.purchase.receiptFilters()).parties).toEqual([{ id: t.vendor, name: 'Hettich' }]);
  });
});
