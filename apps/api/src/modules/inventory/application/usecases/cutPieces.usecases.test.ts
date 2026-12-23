import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FakeAudit, FakeCutPieces, FakeEngine, FakeMasters, FakeProducts, FakeReturns, FakeSales } from '../testing/fakes.js';
import { CutPieceService } from './cutPieces.usecases.js';
import { ProductService } from './products.usecases.js';
import { ReturnService } from './returns.usecases.js';
import { SalesService } from './sales.usecases.js';

const actor = { id: 'u1', role: 'ADMIN' };
const blank = { shortName: null, address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null } as const;
const plain = { brandId: null, size: null, color: null, dimension: null, salePrice: null, costPrice: null, image: null };
const base = { categoryId: null, gstId: null, vendorId: null, minLevel: 0, salePrice: null, costPrice: null, image: null };

async function setup() {
  const masters = new FakeMasters();
  const make = async (input: Parameters<FakeMasters['create']>[0]) => {
    const r = await masters.create(input);
    if (!r.ok) throw new Error('setup');
    return r.master;
  };
  const wh = await make({ ...blank, kind: 'warehouse', name: 'Main', shortName: 'MAIN' });
  const unit = await make({ ...blank, kind: 'unit', name: 'Pieces', shortName: 'pcs' });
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
    ...base, name: 'Profile', unitId: unit.id, canBeCut: true, openingLocationId: rack.id,
    variants: [{ ...plain, code: 'PR-20', length: 20, openingQuantity: 3 }],
  });
  const salesRepo = new FakeSales();
  const returnRepo = new FakeReturns();
  const repo = new FakeCutPieces();
  const sales = new SalesService({ cutPieces: repo, repo: salesRepo, masters, products, engine, users, audit, now });
  const cuts = new CutPieceService({ repo, salesRepo, returnRepo, masters, products, engine, users, audit, now });
  const returns = new ReturnService({ cutPieces: repo, repo: returnRepo, salesRepo, sales, masters, products, engine, users, audit, now } as never);
  const v = p.variants[0]!.id;
  const onHand = async () => (await engine.levels([v])).get(v)?.onHand ?? 0;
  return { products, sales, cuts, returns, repo, productId: p.id, unit: unit.id, rack: rack.id, v, onHand };
}
type T = Awaited<ReturnType<typeof setup>>;

const cut = (t: T, lengths: number[]) =>
  t.cuts.create(actor, { source: 'CUT', variantId: t.v, locationId: t.rack, barLocationId: t.rack, deliveryId: null, lengths, note: null });

async function delivered(t: T, quantity: number) {
  const so = await t.sales.create(actor, {
    customer: { id: 'c1', name: 'Mehta', phone: null, address: null }, projectId: null, deliveryDate: null, note: null,
    lines: [{ variantId: t.v, quantity, freeQuantity: 0, unitPrice: 2000, discountPercent: 0, gstPercent: null }],
  });
  const c = await t.sales.confirm(actor, so.id);
  const d = await t.sales.getDelivery(c.deliveries[0]!.id);
  await t.sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, quantity }] });
  return { so: so.id, delivery: d.id };
}
const leftover = (t: T, deliveryId: string, lengths: number[]) =>
  t.cuts.create(actor, { source: 'DELIVERY', variantId: t.v, locationId: t.rack, barLocationId: null, deliveryId, lengths, note: null });

describe('cutting a bar from stock', () => {
  it('takes one bar out and keeps the pieces', async () => {
    const t = await setup();
    const made = await cut(t, [12, 8]);
    expect(made.map((p) => [p.code, p.length, p.canUndo])).toEqual([['CP-0001', 12, true], ['CP-0002', 8, true]]);
    expect(await t.onHand()).toBe(2);
  });

  it('refuses pieces that add up to more than the bar', async () => {
    const t = await setup();
    await expect(cut(t, [12, 9])).rejects.toThrow('more than the 20 ft bar');
    expect(await t.onHand()).toBe(3);
  });

  it('puts the bar back on undo, but only while the pieces are untouched', async () => {
    const t = await setup();
    const [a] = await cut(t, [12, 8]);
    await t.cuts.undo(actor, a!.id);
    expect(await t.onHand()).toBe(3);
    expect(t.repo.rows.every((r) => r.status === 'UNDONE')).toBe(true);

    const [c, d] = await cut(t, [12, 8]);
    await t.cuts.use(actor, d!.id, { length: 2, note: null });
    await expect(t.cuts.undo(actor, c!.id)).rejects.toThrow('already used');
  });
});

describe('using a piece', () => {
  it('shortens it, then closes it', async () => {
    const t = await setup();
    const [p] = await cut(t, [8]);
    expect((await t.cuts.use(actor, p!.id, { length: 6, note: null })).length).toBe(2);
    await expect(t.cuts.use(actor, p!.id, { length: 3, note: null })).rejects.toThrow('only 2 ft');
    expect((await t.cuts.use(actor, p!.id, { length: 2, note: null })).status).toBe('USED');
  });
});

describe('leftovers from a delivery', () => {
  it('does not touch stock and never exceeds what went out', async () => {
    const t = await setup();
    const { delivery } = await delivered(t, 1);
    const [p] = await leftover(t, delivery, [8]);
    expect(p).toMatchObject({ customerName: 'Mehta', canUndo: false });
    expect(await t.onHand()).toBe(2);
    await expect(leftover(t, delivery, [13])).rejects.toThrow('Only 12 ft');
  });

  it('stops a bar with a saved leftover also being returned whole', async () => {
    const t = await setup();
    const { so, delivery } = await delivered(t, 2);
    await leftover(t, delivery, [8]);
    expect((await t.returns.returnable('CUSTOMER', so)).lines[0]!.returnable).toBe(1);
  });
});

describe('products that can be cut', () => {
  it('needs a length on every size, and keeps it when an older app saves without one', async () => {
    const t = await setup();
    await expect(
      t.products.create(actor, { ...base, name: 'Pipe', unitId: t.unit, canBeCut: true, openingLocationId: null, variants: [{ ...plain, code: 'PI-1', openingQuantity: 0 }] }),
    ).rejects.toThrow('length');
    const after = await t.products.update(actor, t.productId, { variants: [{ ...plain, id: t.v, code: 'PR-20' }] });
    expect(after.variants[0]!.length).toBe(20);
  });
});

/** An order for `count` pieces of `cutLength` feet, confirmed. */
async function cutOrder(t: T, count: number, cutLength: number) {
  const so = await t.sales.create(actor, {
    customer: { id: 'c1', name: 'Mehta', phone: null, address: null }, projectId: null, deliveryDate: null, note: null,
    lines: [{ variantId: t.v, quantity: count, cutLength, freeQuantity: 0, unitPrice: 2000, discountPercent: 0, gstPercent: null }],
  });
  const c = await t.sales.confirm(actor, so.id);
  return { so: so.id, delivery: await t.sales.getDelivery(c.deliveries[0]!.id) };
}
const send = (t: T, d: { id: string; lines: { id: string }[] }, quantity: number) =>
  t.sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, quantity }] });
const reserved = async (t: T) => (await t.products.get(t.productId)).variants[0]!.reserved;
const pieces = (t: T) => t.repo.rows.map((p) => [p.length, p.status, p.source]);

describe('selling cut lengths', () => {
  it('sets aside a leftover first and only the bars still needed', async () => {
    const t = await setup();
    await cut(t, [13]);
    const { delivery } = await cutOrder(t, 2, 12);
    expect(delivery).toMatchObject({ availability: 'READY' });
    expect(delivery.lines[0]).toMatchObject({ expected: 2, reserved: 2, pieces: [{ code: 'CP-0001', cuts: 1 }] });
    expect(await reserved(t)).toBe(1);
    expect(pieces(t)).toEqual([[13, 'RESERVED', 'CUT']]);
  });

  it('takes them on delivery and saves what is left of the bar', async () => {
    const t = await setup();
    await cut(t, [13]);
    const { so, delivery } = await cutOrder(t, 2, 12);
    await send(t, delivery, 2);
    expect(pieces(t)).toEqual([[1, 'AVAILABLE', 'CUT'], [8, 'AVAILABLE', 'ORDER']]);
    expect(await t.onHand()).toBe(1);
    expect(await reserved(t)).toBe(0);
    expect((await t.sales.get(so)).status).toBe('DELIVERED');
    expect((await t.returns.returnable('CUSTOMER', so)).lines).toEqual([]);
  });

  it('cuts several pieces from one bar', async () => {
    const t = await setup();
    const { delivery } = await cutOrder(t, 3, 6);
    expect(await reserved(t)).toBe(1);
    await send(t, delivery, 3);
    expect(pieces(t)).toEqual([[2, 'AVAILABLE', 'ORDER']]);
    expect(await t.onHand()).toBe(2);
  });

  it('keeps the rest waiting after a short delivery', async () => {
    const t = await setup();
    const { so, delivery } = await cutOrder(t, 4, 12);
    expect(delivery.availability).toBe('PARTIAL');
    await send(t, delivery, 1);
    expect(await t.onHand()).toBe(2);
    expect(await reserved(t)).toBe(2);
    const next = (await t.sales.get(so)).deliveries.find((d) => d.status === 'READY')!;
    expect((await t.sales.getDelivery(next.id)).lines[0]).toMatchObject({ expected: 3, reserved: 2 });
  });

  it('gives pieces and bars back when the order is cancelled', async () => {
    const t = await setup();
    await cut(t, [13]);
    const { so } = await cutOrder(t, 2, 12);
    await t.sales.cancel(actor, so);
    expect(pieces(t)).toEqual([[13, 'AVAILABLE', 'CUT']]);
    expect(await reserved(t)).toBe(0);
  });

  it('refuses a length longer than the bar', async () => {
    const t = await setup();
    await expect(cutOrder(t, 1, 25)).rejects.toThrow('cannot be cut');
  });
});
