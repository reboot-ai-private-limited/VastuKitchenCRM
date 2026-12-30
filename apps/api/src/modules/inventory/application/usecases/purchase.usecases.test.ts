import { listReceiptsQuerySchema, orderLineTotals, poLineInputSchema, purchaseOrderSchema } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FakeAudit, FakeEngine, FakeMasters, FakeProducts, FakePurchase } from '../testing/fakes.js';
import { ProductService } from './products.usecases.js';
import type { ProjectLookup } from './projectLookup.js';
import { PurchaseService } from './purchase.usecases.js';

const actor = { id: 'u1', role: 'ADMIN' };
const blank = { shortName: null, address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null } as const;

async function setup(extra: { projects?: ProjectLookup } = {}) {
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
  const productsRepo = new FakeProducts();
  const products = new ProductService({
    products: productsRepo,
    masters,
    engine,
    storage: { rootFolder: 'root', imageUrls: () => ({ url: '', thumbUrl: '' }) } as unknown as StoragePort,
    users: { find: async (ids) => ids.map((id) => ({ id, name: 'Asha' })) },
    audit,
    now: () => new Date('2026-12-19T10:00:00Z'),
  });
  const p = await products.create(actor, {
    name: 'Hinge', categoryId: null, unitId: unit.master.id, gstId: gst.master.id, vendorId: null, minLevel: 0,
    salePrice: null, costPrice: null, image: null, openingLocationId: null,
    variants: [{ code: 'H-1', brandId: null, size: null, color: null, dimension: null, salePrice: null, costPrice: null, image: null, openingQuantity: 0 }],
  });
  const repo = new FakePurchase();
  const po = new PurchaseService({
    ...extra,
    repo,
    masters,
    products,
    engine,
    users: { find: async (ids) => ids.map((id) => ({ id, name: 'Asha' })) },
    audit,
    now: () => new Date('2026-12-19T10:00:00Z'),
  });
  return { po, repo, audit, engine, products, vendor: vendor.master.id, rack: rack.master.id, variantId: p.variants[0]!.id };
}

const body = (t: Awaited<ReturnType<typeof setup>>, quantity = 10) => ({
  vendorId: t.vendor,
  expectedDate: null,
  note: null,
  lines: [{ variantId: t.variantId, quantity, unitPrice: 100 }],
});

describe('purchase orders and receipts', () => {
  it('makes a numbered quotation with GST from the product, counting nothing yet', async () => {
    const t = await setup();
    const q = await t.po.create(actor, body(t));
    expect(q).toMatchObject({ number: 'PO/2026/0001', status: 'QUOTATION', subtotal: 1000, taxAmount: 180, total: 1180 });
    expect(q.receipts).toEqual([]);
    expect((await t.engine.onHand([t.variantId])).get(t.variantId)).toBe(0);
  });

  it('validates paise and rounds fractional quantities and GST per line', () => {
    const line = { variantId: 'v1', unitPrice: 19.99 };
    expect(poLineInputSchema.safeParse(line).success).toBe(true);
    expect(poLineInputSchema.safeParse({ ...line, unitPrice: 19.999 }).success).toBe(false);
    expect(orderLineTotals(1.005, 1, 0).amount).toBe(1.01);
    expect(orderLineTotals(1, 1.25, 18)).toEqual({ amount: 1.25, tax: 0.23, total: 1.48 });
  });

  it('retains paise on orders and partial receipts', async () => {
    const t = await setup();
    const draft = await t.po.create(actor, {
      ...body(t), lines: [{ variantId: t.variantId, quantity: 3, unitPrice: 19.99 }],
    });
    expect(purchaseOrderSchema.parse(draft)).toMatchObject({ subtotal: 59.97, taxAmount: 10.79, total: 70.76 });
    const order = await t.po.confirm(actor, draft.id);
    const receipt = await t.po.getReceipt(order.receipts[0]!.id);
    await t.po.validateReceipt(actor, receipt.id, {
      locationId: t.rack, lines: [{ lineId: receipt.lines[0]!.id, quantity: 1 }],
    });
    expect(await t.po.get(order.id)).toMatchObject({ receivedSubtotal: 19.99, receivedTaxAmount: 3.6, receivedTotal: 23.59 });
  });

  it('keeps the PO unit separate from the stock unit without converting quantities', async () => {
    const t = await setup();
    const line = body(t, 3).lines[0]!;
    const q = await t.po.create(actor, { ...body(t), lines: [{ ...line, unit: 'box' }] });
    expect(q.lines[0]).toMatchObject({ unit: 'box', quantity: 3 });
    const updated = await t.po.update(actor, q.id, { lines: [{ ...line, unit: 'pack' }] });
    expect(updated.lines[0]?.unit).toBe('pack');
    const confirmed = await t.po.confirm(actor, q.id);
    expect(confirmed.lines[0]?.unit).toBe('pack');
    const receipt = await t.po.getReceipt(confirmed.receipts[0]!.id);
    expect(receipt.lines[0]).toMatchObject({ unit: 'pcs', expected: 3 });
  });

  it('a quotation saves without quantity or price (GST kept), but cannot be confirmed until they are filled', async () => {
    const t = await setup();
    const q = await t.po.create(actor, { ...body(t), lines: [{ variantId: t.variantId, quantity: 0, unitPrice: 0, gstPercent: 12, description: 'Matte finish' }] });
    expect(q.lines[0]).toMatchObject({ quantity: 0, unitPrice: 0, gstPercent: 12, description: 'Matte finish' });
    await expect(t.po.confirm(actor, q.id)).rejects.toThrow(/quantity and price/);
    const fixed = await t.po.update(actor, q.id, { lines: [{ variantId: t.variantId, quantity: 5, unitPrice: 80, gstPercent: 12 }] });
    expect((await t.po.confirm(actor, fixed.id)).status).toBe('CONFIRMED');
  });

  it('a vendor overview counts confirmed orders only, with each product\'s price over time', async () => {
    const t = await setup();
    const q = await t.po.create(actor, body(t, 10)); // stays a quotation
    const a = await t.po.confirm(actor, (await t.po.create(actor, { ...body(t, 10), lines: [{ variantId: t.variantId, quantity: 10, unitPrice: 100 }] })).id);
    const b = await t.po.confirm(actor, (await t.po.create(actor, { ...body(t, 5), lines: [{ variantId: t.variantId, quantity: 5, unitPrice: 120 }] })).id);
    const c = await t.po.create(actor, body(t, 3));
    await t.po.cancel(actor, c.id);
    const o = await t.po.vendorOverview(t.vendor);
    expect(o).toMatchObject({ orders: 2, openOrders: 2, toReceive: 15 });
    expect(o.valueBought).toBe(a.total + b.total);
    expect(o.prices).toHaveLength(1);
    expect(o.prices[0]).toMatchObject({ minPrice: 100, maxPrice: 120, lastPrice: 120, totalQuantity: 15 });
    expect(o.prices[0]!.history.map((h) => h.unitPrice)).toEqual([120, 100]);
    expect(q.status).toBe('QUOTATION');
  });

  it('can be edited as a quotation but not once confirmed', async () => {
    const t = await setup();
    const q = await t.po.create(actor, body(t));
    expect((await t.po.update(actor, q.id, { note: 'rush' })).note).toBe('rush');
    const c = await t.po.confirm(actor, q.id);
    expect(c.status).toBe('CONFIRMED');
    expect(c.receipts).toHaveLength(1);
    await expect(t.po.update(actor, q.id, { note: 'late' })).rejects.toThrow(/Only a quotation/);
    await expect(t.po.confirm(actor, q.id)).rejects.toThrow(/already confirmed/);
  });

  it('receives in parts: a short receipt leaves a backorder and the order stays open', async () => {
    const t = await setup();
    const q = await t.po.confirm(actor, (await t.po.create(actor, body(t))).id);
    const first = q.receipts[0]!;
    const r1 = await t.po.getReceipt(first.id);
    const done = await t.po.validateReceipt(actor, first.id, {
      locationId: t.rack,
      lines: [{ lineId: r1.lines[0]!.id, quantity: 6 }],
    });
    expect(done).toMatchObject({ status: 'DONE', location: 'MAIN/Rack 1' });
    expect((await t.engine.onHand([t.variantId])).get(t.variantId)).toBe(6);
    const mid = await t.po.get(q.id);
    expect(mid.status).toBe('PARTLY_RECEIVED');
    expect(mid.lines[0]!.receivedQuantity).toBe(6);
    const back = mid.receipts.find((r) => r.status === 'READY')!;
    const list = async (status: string) => {
      const result = await t.po.listReceipts(listReceiptsQuerySchema.parse({ status }));
      return result.items.map((item) => item.id);
    };
    expect(await list('PARTIAL')).toEqual([first.id]);
    expect(await list('READY')).toEqual([back.id]);
    expect(await list('FULL')).toEqual([]);
    const rb = await t.po.getReceipt(back.id);
    expect(rb.lines[0]!.expected).toBe(4);
    expect(rb.lines[0]).toMatchObject({ orderedTotal: 10, receivedSoFar: 6 });
    await t.po.validateReceipt(actor, back.id, { locationId: t.rack, lines: [{ lineId: rb.lines[0]!.id, quantity: 4 }] });
    expect(await list('PARTIAL')).toEqual([first.id]);
    expect(await list('FULL')).toEqual([back.id]);
    expect(await list('DONE')).toHaveLength(2);
    expect((await t.po.get(q.id)).status).toBe('RECEIVED');
    expect((await t.engine.onHand([t.variantId])).get(t.variantId)).toBe(10);
  });

  it.each([[0.3, 0.1, 0.2], [0.8, 0.7, 0.1], [0.7, 0.6, 0.1], [0.3, 0.299, 0.001]])(
    'receives %s in two parts without a phantom balance',
    async (ordered, first, balance) => {
      const t = await setup();
      const order = await t.po.confirm(actor, (await t.po.create(actor, body(t, ordered))).id);
      const receive = async (id: string, quantity: number) => {
        const receipt = await t.po.getReceipt(id);
        return t.po.validateReceipt(actor, id, {
          locationId: t.rack, lines: [{ lineId: receipt.lines[0]!.id, quantity }],
        });
      };
      await receive(order.receipts[0]!.id, first);
      const partial = await t.po.get(order.id);
      const waiting = partial.receipts.find((r) => r.status === 'READY')!;
      const stored = (await t.repo.findReceipt(waiting.id))!.lines[0]!;
      expect(stored.expected).toBe(balance);
      // Existing backorders can contain the old floating-point subtraction result.
      stored.expected = ordered - first;
      expect((await t.po.getReceipt(waiting.id)).lines[0]!.expected).toBe(balance);
      await expect(receive(waiting.id, balance + 0.001)).rejects.toThrow(/more than/);
      await receive(waiting.id, balance);
      const completed = await t.po.get(order.id);
      expect(completed.status).toBe('RECEIVED');
      expect(completed.receipts.some((r) => r.status === 'READY')).toBe(false);
      expect(completed.lines[0]!.receivedQuantity).toBe(ordered);
      expect((await t.engine.onHand([t.variantId])).get(t.variantId)).toBeCloseTo(ordered, 10);
    },
  );

  it('refuses to receive more than ordered, or the same receipt twice', async () => {
    const t = await setup();
    const q = await t.po.confirm(actor, (await t.po.create(actor, body(t))).id);
    const rid = q.receipts[0]!.id;
    const line = (await t.po.getReceipt(rid)).lines[0]!.id;
    await expect(t.po.validateReceipt(actor, rid, { locationId: t.rack, lines: [{ lineId: line, quantity: 11 }] })).rejects.toThrow(/more than/);
    await t.po.validateReceipt(actor, rid, { locationId: t.rack, lines: [{ lineId: line, quantity: 10 }] });
    await expect(t.po.validateReceipt(actor, rid, { locationId: t.rack, lines: [{ lineId: line, quantity: 10 }] })).rejects.toThrow(/already done/);
    expect((await t.engine.onHand([t.variantId])).get(t.variantId)).toBe(10);
  });

  it('cancelling a confirmed order cancels its waiting receipt; after a part-receipt it closes the order', async () => {
    const t = await setup();
    const a = await t.po.confirm(actor, (await t.po.create(actor, body(t))).id);
    expect((await t.po.cancel(actor, a.id)).status).toBe('CANCELLED');
    const b = await t.po.confirm(actor, (await t.po.create(actor, body(t))).id);
    const rid = b.receipts[0]!.id;
    const line = (await t.po.getReceipt(rid)).lines[0]!.id;
    await t.po.validateReceipt(actor, rid, { locationId: t.rack, lines: [{ lineId: line, quantity: 3 }] });
    const closed = await t.po.cancel(actor, b.id);
    // Part came and the rest was cancelled: closed short, and worth only what came (3 of 10 at 100 + 18% GST).
    expect(closed.status).toBe('CLOSED_SHORT');
    expect(closed.total).toBe(1180);
    expect(closed).toMatchObject({ receivedSubtotal: 300, receivedTaxAmount: 54, receivedTotal: 354 });
    await expect(t.po.cancel(actor, b.id)).rejects.toThrow(/already/);
  });

  it('writes the audit trail for each step', async () => {
    const t = await setup();
    const q = await t.po.confirm(actor, (await t.po.create(actor, body(t))).id);
    const line = (await t.po.getReceipt(q.receipts[0]!.id)).lines[0]!.id;
    await t.po.validateReceipt(actor, q.receipts[0]!.id, { locationId: t.rack, lines: [{ lineId: line, quantity: 10 }] });
    expect(t.audit.lines.map((l) => l.action).filter((a) => /^(purchase|receipt)/.test(a))).toEqual([
      'purchase_order.create',
      'purchase_order.confirm',
      'receipt.validate',
    ]);
  });
});

describe('where a purchase order came from', () => {
  const asha = { id: 'cust1', name: 'Asha', phone: '9000000001' };
  const projects = {
    names: async (ids: string[]) => ids.map((id) => ({ id, name: 'Asha’s kitchen' })),
    find: async (id: string) => (id === 'p1' ? { customerId: 'cust1' } : { customerId: 'someone-else' }),
  };

  it('a BOQ order is marked, a typed one is not', async () => {
    const t = await setup({ projects });
    const typed = await t.po.create(actor, body(t));
    const boq = await t.po.create(actor, { ...body(t), salesOrderId: 'so1', customer: asha, projectId: 'p1' }, { fromBoq: true });
    expect(typed).toMatchObject({ source: 'MANUAL', customer: null, projectId: null, projectName: null });
    expect(boq).toMatchObject({ source: 'BOQ', customer: asha, projectId: 'p1', projectName: 'Asha’s kitchen' });
  });

  it('takes a customer and project by hand, only if the project is that customer’s', async () => {
    const t = await setup({ projects });
    const q = await t.po.create(actor, { ...body(t), customer: asha, projectId: 'p1' });
    expect(q).toMatchObject({ source: 'MANUAL', projectId: 'p1' });
    await expect(t.po.create(actor, { ...body(t), customer: asha, projectId: 'p2' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(t.po.create(actor, { ...body(t), projectId: 'p1' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(t.po.update(actor, q.id, { customer: null })).rejects.toMatchObject({ statusCode: 400 });
    expect(await t.po.update(actor, q.id, { customer: null, projectId: null })).toMatchObject({ customer: null, projectId: null });
  });

  it('keeps what the BOQ filled in when its quotation is edited', async () => {
    const t = await setup({ projects });
    const q = await t.po.create(actor, { ...body(t), customer: asha, projectId: 'p1' }, { fromBoq: true });
    expect(await t.po.update(actor, q.id, { customer: null, projectId: null })).toMatchObject({ customer: asha, projectId: 'p1' });
  });
});
