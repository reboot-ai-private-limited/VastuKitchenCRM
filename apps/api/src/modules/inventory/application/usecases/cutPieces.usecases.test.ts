import { cutFromFeet, cutToFeet } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FakeAudit, FakeCutPieces, FakePurchase, FakeEngine, FakeMasters, FakeProducts, FakeReturns, FakeSales } from '../testing/fakes.js';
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
  const salesRepo = new FakeSales();
  const repo = new FakeCutPieces();
  const engine = new FakeEngine();
  const users = { find: async (ids: string[]) => ids.map((id) => ({ id, name: 'Asha' })) };
  const now = () => new Date('2026-12-23T10:00:00Z');
  const products = new ProductService({
    products: new FakeProducts(), masters, engine, users, audit, now,
    cutInUse: async (ids) => (await repo.availableFor(ids, 0)).length > 0 || (await salesRepo.hasOpenCutLines(ids)),
    storage: { rootFolder: 'root', imageUrls: () => ({ url: '', thumbUrl: '' }) } as unknown as StoragePort,
  });
  const p = await products.create(actor, {
    ...base, name: 'Profile', unitId: unit.id, canBeCut: true, openingLocationId: rack.id,
    variants: [{ ...plain, code: 'PR-20', length: 20, openingQuantity: 3 }],
  });
  const returnRepo = new FakeReturns();
  const sales = new SalesService({ cutPieces: repo, repo: salesRepo, masters, products, engine, users, audit, now });
  const cuts = new CutPieceService({ onStockMoved: (ids) => sales.allocate(ids), repo, salesRepo, returnRepo, masters, products, engine, users, audit, now });
  const returns = new ReturnService({ cutPieces: repo, purchaseRepo: new FakePurchase(), repo: returnRepo, salesRepo, sales, masters, products, engine, users, audit, now } as never);
  const v = p.variants[0]!.id;
  const onHand = async () => (await engine.levels([v])).get(v)?.onHand ?? 0;
  return { products, sales, salesRepo, returnRepo, cuts, returns, repo, productId: p.id, unit: unit.id, rack: rack.id, v, onHand };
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
    expect(made.map((p) => [p.code, p.length])).toEqual([['CP-0001', 12], ['CP-0002', 8]]);
    expect(await t.onHand()).toBe(2);
  });

  it('refuses pieces that add up to more than the bar', async () => {
    const t = await setup();
    await expect(cut(t, [12, 9])).rejects.toThrow('more than the 20 ft bar');
    expect(await t.onHand()).toBe(3);
  });

});

describe('using a piece', () => {
  it('shortens it, then closes it', async () => {
    const t = await setup();
    const [p] = await cut(t, [8]);
    expect((await t.cuts.recut(actor, p!.id, { used: 6, split: [], note: null })).length).toBe(2);
    await expect(t.cuts.recut(actor, p!.id, { used: 3, split: [], note: null })).rejects.toThrow('only 2 ft');
    expect((await t.cuts.recut(actor, p!.id, { used: 2, split: [], note: null })).status).toBe('USED');
  });
});

describe('leftovers from a delivery', () => {
  it('does not touch stock and never exceeds what went out', async () => {
    const t = await setup();
    const { delivery } = await delivered(t, 1);
    const [p] = await leftover(t, delivery, [8]);
    expect(p).toMatchObject({ customerName: 'Mehta' });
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
  it('lets a size be left out, and keeps a saved one when an older app saves without it', async () => {
    const t = await setup();
    const pipe = await t.products.create(actor, { ...base, name: 'Pipe', unitId: t.unit, canBeCut: true, openingLocationId: null, variants: [{ ...plain, code: 'PI-1', openingQuantity: 0 }] });
    expect(pipe.variants[0]!.length).toBeNull();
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

describe('cutting and correcting a piece', () => {
  it('splits a piece, keeps a history', async () => {
    const t = await setup();
    await cut(t, [13]);
    const id = t.repo.rows[0]!.id;
    const after = await t.cuts.recut(actor, id, { used: null, split: [6], note: null });
    expect(after).toMatchObject({ length: 7 });
    expect(after.history[0]!.text).toBe('cut off 6 ft; 7 ft left');
    expect(pieces(t)).toEqual([[7, 'AVAILABLE', 'CUT'], [6, 'AVAILABLE', 'SPLIT']]);
    await expect(t.cuts.recut(actor, id, { used: 5, split: [3], note: null })).rejects.toThrow('only 7 ft');
  });

  it('corrects a length with a reason, never past the bar', async () => {
    const t = await setup();
    await cut(t, [13]);
    const id = t.repo.rows[0]!.id;
    expect(await t.cuts.correct(actor, id, { length: 11, reason: 'end bent' })).toMatchObject({ length: 11 });
    await expect(t.cuts.correct(actor, id, { length: 25, reason: 'x' })).rejects.toThrow('longer than');
  });

  it('plans an order line without holding anything', async () => {
    const t = await setup();
    await cut(t, [13]);
    expect(await t.cuts.plan({ variantId: t.v, length: 12, count: 3 })).toMatchObject({ fromPieces: 1, bars: 2, barLength: 20 });
    expect(pieces(t)).toEqual([[13, 'AVAILABLE', 'CUT']]);
  });
});

describe('leftovers of another size', () => {
  async function twoSizes() {
    const t = await setup();
    const p = await t.products.update(actor, t.productId, {
      variants: [
        { id: t.v, code: 'PR-20', size: '20 ft', length: 20 },
        { code: 'PR-10', size: '10 ft', length: 10 },
      ],
    } as never);
    return { ...t, short: p.variants.find((x) => x.code === 'PR-10')!.id };
  }
  const order = async (t: T, variantId: string) => {
    const so = await t.sales.create(actor, {
      customer: { id: 'c1', name: 'Mehta', phone: null, address: null }, projectId: null, deliveryDate: null, note: null,
      lines: [{ variantId, quantity: 2, cutLength: 8, freeQuantity: 0, unitPrice: 1000, discountPercent: 0, gstPercent: null }],
    });
    return (await t.sales.confirm(actor, so.id)).deliveries[0]!.id;
  };

  it('are used for a length that a shorter size would also fit', async () => {
    const t = await twoSizes();
    await cut(t, [11, 9]);
    expect(await t.cuts.plan({ variantId: t.short, length: 8, count: 2 })).toMatchObject({ barLength: 10, fromPieces: 2, bars: 0 });
    const d = await t.sales.getDelivery(await order(t, t.short));
    expect(d.lines[0]).toMatchObject({ reserved: 2 });
    await send(t, d, 2);
    expect(pieces(t)).toEqual([[3, 'AVAILABLE', 'CUT'], [1, 'AVAILABLE', 'CUT']]);
  });

  it('reach an order already waiting when they are saved', async () => {
    const t = await twoSizes();
    const id = await order(t, t.short);
    expect((await t.sales.getDelivery(id)).lines[0]).toMatchObject({ reserved: 0 });
    await cut(t, [11, 9]);
    expect((await t.sales.getDelivery(id)).lines[0]).toMatchObject({ reserved: 2 });
  });
});

describe('a damaged piece', () => {
  it('leaves the list of free pieces, is logged as damage, and can be put back', async () => {
    const t = await setup();
    const [piece] = await cut(t, [5]);
    const gone = await t.cuts.remove(actor, piece!.id, { reason: 'bent', damaged: 'BROKEN' });
    expect(gone.status).toBe('SCRAPPED');
    expect((await t.repo.damagedBetween()).map((p) => p.damaged?.reason)).toEqual(['BROKEN']);
    expect((await t.cuts.undoDamage(actor, piece!.id)).status).toBe('AVAILABLE');
    expect(await t.repo.damagedBetween()).toEqual([]);
    await expect(t.cuts.undoDamage(actor, piece!.id)).rejects.toThrow(/not marked damaged/);
  });
});

describe('the unit a cut length is typed in', () => {
  it('is kept, shown back as typed, and survives an edit that leaves it out', async () => {
    const t = await setup();
    const line = { variantId: t.v, quantity: 1, freeQuantity: 0, unitPrice: 2000, discountPercent: 0, gstPercent: null };
    const so = await t.sales.create(actor, {
      customer: { id: 'c1', name: 'Mehta', phone: null, address: null }, projectId: null, deliveryDate: null, note: null,
      lines: [{ ...line, cutLength: cutToFeet(1, 'm'), cutUnit: 'm' }],
    });
    expect(so.lines[0]).toMatchObject({ cutLength: 3.2808, cutUnit: 'm' });
    expect(so.lines[0]!.label).toContain('cut 1 m');
    const edited = await t.sales.update(actor, so.id, { lines: [line] });
    expect(edited.lines[0]).toMatchObject({ cutLength: 3.2808, cutUnit: 'm' });
    expect(cutFromFeet(cutToFeet(18, 'in'), 'in')).toBe(18);
  });
});

describe('marking products as cannot be cut', () => {
  const mark = (t: T) => t.products.unmarkCuttable(actor, { productIds: [t.productId] });

  it('skips a product with an unfinished cut order', async () => {
    const t = await setup();
    await cutOrder(t, 1, 8);
    expect(await mark(t)).toEqual({ unmarked: 0, skipped: ['Profile'] });
  });

  it('skips one with pieces in stock', async () => {
    const t = await setup();
    await cut(t, [8]);
    expect((await mark(t)).unmarked).toBe(0);
  });

  it('unmarks an idle one and keeps the lengths', async () => {
    const t = await setup();
    expect(await mark(t)).toEqual({ unmarked: 1, skipped: [] });
    const after = await t.products.get(t.productId);
    expect([after.canBeCut, after.variants[0]!.length]).toEqual([false, 20]);
  });
});
