import { savedCut, type BoxSize, type ValidateDeliveryBodyDto } from '@vastu/contracts';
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
    storage: { rootFolder: 'root', imageUrls: () => ({ url: '', thumbUrl: '' }) } as unknown as StoragePort,
  });
  const p = await products.create(actor, {
    ...base, name: 'Profile', unitId: unit.id, openingLocationId: rack.id,
    variants: [{ ...plain, code: 'PR-20', length: 20, openingQuantity: 3 }],
  });
  const returnRepo = new FakeReturns();
  const sales = new SalesService({ cutPieces: repo, repo: salesRepo, masters, products, engine, users, audit, now });
  const cuts = new CutPieceService({ onStockMoved: (ids) => sales.allocate(ids), repo, salesRepo, masters, products, engine, users, audit, now });
  const returns = new ReturnService({ cutPieces: repo, purchaseRepo: new FakePurchase(), repo: returnRepo, salesRepo, sales, masters, products, engine, users, audit, now } as never);
  const v = p.variants[0]!.id;
  const onHand = async () => (await engine.levels([v])).get(v)?.onHand ?? 0;
  return { products, sales, salesRepo, returnRepo, cuts, returns, repo, productId: p.id, unit: unit.id, rack: rack.id, v, onHand };
}
type T = Awaited<ReturnType<typeof setup>>;

/** A size typed in millimetres. */
const mm = (length: number, width: number | null = null): BoxSize => ({ length, width, height: null, unit: 'mm' });
const cut = (t: T, sizes: BoxSize[]) =>
  t.cuts.create(actor, { source: 'CUT', variantId: t.v, locationId: t.rack, barLocationId: t.rack, deliveryId: null, pieces: sizes, note: null });

const order = { customer: { id: 'c1', name: 'Mehta', phone: null, address: null }, projectId: null, deliveryDate: null, note: null };
const priced = { freeQuantity: 0, unitPrice: 2000, discountPercent: 0, gstPercent: null };

async function delivered(t: T, quantity: number) {
  const so = await t.sales.create(actor, { ...order, lines: [{ ...priced, variantId: t.v, quantity }] });
  const c = await t.sales.confirm(actor, so.id);
  const d = await t.sales.getDelivery(c.deliveries[0]!.id);
  await t.sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, quantity }] });
  return { so: so.id, delivery: d.id };
}
const leftover = (t: T, deliveryId: string, sizes: BoxSize[]) =>
  t.cuts.create(actor, { source: 'DELIVERY', variantId: t.v, locationId: t.rack, barLocationId: null, deliveryId, pieces: sizes, note: null });

/** An order for `count` pieces cut to `size`, confirmed; `units` whole ones are set aside. */
async function cutOrder(t: T, count: number, size: BoxSize, units: number | null = null) {
  const so = await t.sales.create(actor, { ...order, lines: [{ ...priced, variantId: t.v, quantity: count, cutTo: size, cutUnits: units }] });
  const c = await t.sales.confirm(actor, so.id);
  return { so: so.id, delivery: await t.sales.getDelivery(c.deliveries[0]!.id) };
}
type Line = Omit<ValidateDeliveryBodyDto['lines'][number], 'lineId'>;
const send = (t: T, d: { id: string; lines: { id: string }[] }, line: Line) =>
  t.sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, ...line }] });
const left = (t: T, ...sizes: BoxSize[]) => sizes.map((x) => ({ ...x, locationId: t.rack }));
const reserved = async (t: T) => (await t.products.get(t.productId)).variants[0]!.reserved;
const pieces = (t: T) => t.repo.rows.map((p) => [p.length, p.status, p.source]);

describe('cutting one from stock', () => {
  it('takes one out and keeps the pieces as typed, whatever they add up to', async () => {
    const t = await setup();
    const made = await cut(t, [mm(5000), mm(4000, 300)]);
    expect(made.map((p) => [p.code, p.size])).toEqual([['CP-0001', mm(5000)], ['CP-0002', mm(4000, 300)]]);
    expect(await t.onHand()).toBe(2);
  });

  it('lists only the racks that still hold a whole unit', async () => {
    const t = await setup();
    expect((await t.cuts.racks(t.v)).map((r) => [r.location, r.quantity])).toEqual([[expect.stringContaining('Rack 1'), 3]]);
    for (let i = 0; i < 3; i++) await cut(t, [mm(100)]);
    expect(await t.cuts.racks(t.v)).toEqual([]);
  });
});

describe('leftovers from a delivery', () => {
  it('does not touch stock', async () => {
    const t = await setup();
    const { delivery } = await delivered(t, 1);
    const [p] = await leftover(t, delivery, [mm(800)]);
    expect(p).toMatchObject({ customerName: 'Mehta', size: mm(800) });
    expect(await t.onHand()).toBe(2);
  });

  it('stops the one that was opened also being returned whole', async () => {
    const t = await setup();
    const { so, delivery } = await delivered(t, 2);
    await leftover(t, delivery, [mm(800), mm(200)]);
    expect((await t.returns.returnable('CUSTOMER', so)).lines[0]!.returnable).toBe(1);
  });
});

describe('selling cut sizes', () => {
  it('takes any size, sets nothing aside unless staff say how many, and is priced per piece', async () => {
    const t = await setup();
    const { delivery } = await cutOrder(t, 4, mm(99_000));
    expect(delivery).toMatchObject({ availability: 'READY' });
    expect(delivery.lines[0]).toMatchObject({ expected: 4, reserved: 4, unitsAside: 0, cutTo: mm(99_000) });
    expect(await reserved(t)).toBe(0);
  });

  it('sets aside the units staff typed', async () => {
    const t = await setup();
    const { delivery } = await cutOrder(t, 4, mm(600), 2);
    expect(delivery.lines[0]).toMatchObject({ unitsAside: 2 });
    expect(await reserved(t)).toBe(2);
  });

  it('needs the number used and every leftover before it can go', async () => {
    const t = await setup();
    const { delivery } = await cutOrder(t, 2, mm(600), 1);
    await expect(send(t, delivery, { quantity: 2 })).rejects.toThrow('how many whole units');
    await expect(send(t, delivery, { quantity: 2, used: 1 })).rejects.toThrow('Type what is left');
    await expect(send(t, delivery, { quantity: 2, used: 1, nothingLeft: true, leftovers: left(t, mm(10)) })).rejects.toThrow('Type what is left');
    await expect(send(t, delivery, { quantity: 0, used: 1, nothingLeft: true })).rejects.toThrow('how many pieces');
    await expect(send(t, delivery, { quantity: 3, used: 1, nothingLeft: true })).rejects.toThrow('Only 2 pieces');
    expect(await t.onHand()).toBe(3);
  });

  it('takes the units used and keeps each typed leftover', async () => {
    const t = await setup();
    const { so, delivery } = await cutOrder(t, 2, mm(600), 1);
    await send(t, delivery, { quantity: 2, used: 2, leftovers: left(t, mm(4800), mm(1200, 300)) });
    expect(await t.onHand()).toBe(1);
    expect(await reserved(t)).toBe(0);
    expect(pieces(t)).toEqual([[4800, 'AVAILABLE', 'ORDER'], [1200, 'AVAILABLE', 'ORDER']]);
    expect((await t.sales.get(so)).status).toBe('DELIVERED');
    expect((await t.returns.returnable('CUSTOMER', so)).lines).toEqual([]);
  });

  it('accepts "nothing left"', async () => {
    const t = await setup();
    const { delivery } = await cutOrder(t, 1, mm(600));
    await send(t, delivery, { quantity: 1, used: 1, nothingLeft: true });
    expect(await t.onHand()).toBe(2);
    expect(pieces(t)).toEqual([]);
  });

  it('cuts from a picked leftover without touching stock', async () => {
    const t = await setup();
    const [p] = await cut(t, [mm(900)]);
    const { delivery } = await cutOrder(t, 1, mm(600));
    await send(t, delivery, { quantity: 1, used: 0, pieceIds: [p!.id], leftovers: left(t, mm(300)) });
    expect(await t.onHand()).toBe(2);
    expect(pieces(t)).toEqual([[900, 'USED', 'CUT'], [300, 'AVAILABLE', 'ORDER']]);
    expect(t.repo.rows[1]!.note).toBe('From CP-0001');
  });

  it('refuses more units than are free, and leaves nothing held', async () => {
    const t = await setup();
    const [p] = await cut(t, [mm(900)]);
    const { delivery } = await cutOrder(t, 1, mm(600));
    await expect(send(t, delivery, { quantity: 1, used: 9, pieceIds: [p!.id], nothingLeft: true })).rejects.toThrow('Only 2 whole units');
    expect(await reserved(t)).toBe(0);
    expect(pieces(t)).toEqual([[900, 'AVAILABLE', 'CUT']]);
  });

  it('keeps the rest waiting after a short delivery, less the units already used', async () => {
    const t = await setup();
    const { so, delivery } = await cutOrder(t, 4, mm(600), 3);
    await send(t, delivery, { quantity: 1, used: 1, nothingLeft: true });
    expect(await t.onHand()).toBe(2);
    expect(await reserved(t)).toBe(2);
    const next = (await t.sales.get(so)).deliveries.find((d) => d.status === 'READY')!;
    expect((await t.sales.getDelivery(next.id)).lines[0]).toMatchObject({ expected: 3, unitsAside: 2 });
  });

  it('gives the units back when the order is cancelled', async () => {
    const t = await setup();
    const { so } = await cutOrder(t, 2, mm(600), 2);
    await t.sales.cancel(actor, so);
    expect(await reserved(t)).toBe(0);
  });

  it('keeps the size on an edit from a screen that does not send it', async () => {
    const t = await setup();
    const line = { ...priced, variantId: t.v, quantity: 1 };
    const so = await t.sales.create(actor, { ...order, lines: [{ ...line, cutTo: mm(600, 400), cutUnits: 1 }] });
    expect(so.lines[0]!.label).toContain('cut 600 × 400 mm');
    expect((await t.sales.update(actor, so.id, { lines: [line] })).lines[0]).toMatchObject({ cutTo: mm(600, 400), cutUnits: 1 });
    expect((await t.sales.update(actor, so.id, { lines: [{ ...line, cutTo: null }] })).lines[0]).toMatchObject({ cutTo: null, cutUnits: null });
  });
});

describe('a line saved before sizes had units', () => {
  it('reads its feet, or the unit it was typed in', () => {
    expect(savedCut({ cutLength: 4, cutWidth: 2 })).toEqual({ length: 4, width: 2, height: null, unit: 'ft' });
    expect(savedCut({ cutLength: 3.2808, cutUnit: 'm' })).toEqual({ length: 1, width: null, height: null, unit: 'm' });
    expect(savedCut({})).toBeNull();
  });
});

describe('cutting and correcting a piece', () => {
  it('keeps the code on the first piece left, and closes it when nothing is', async () => {
    const t = await setup();
    const [p] = await cut(t, [mm(1300)]);
    const after = await t.cuts.recut(actor, p!.id, { left: [mm(700), mm(500)], nothingLeft: false, note: null });
    expect(after).toMatchObject({ size: mm(700) });
    expect(after.history[0]!.text).toBe('cut; left 700 mm and 500 mm');
    expect(pieces(t)).toEqual([[700, 'AVAILABLE', 'CUT'], [500, 'AVAILABLE', 'SPLIT']]);
    expect((await t.cuts.recut(actor, p!.id, { left: [], nothingLeft: true, note: null })).status).toBe('USED');
  });

  it('corrects a size with a reason', async () => {
    const t = await setup();
    const [p] = await cut(t, [mm(1300)]);
    expect(await t.cuts.correct(actor, p!.id, { size: mm(1100, 200), reason: 'end bent' })).toMatchObject({ size: mm(1100, 200) });
  });
});

describe('a damaged piece', () => {
  it('leaves the list of free pieces, is logged as damage, and can be put back', async () => {
    const t = await setup();
    const [piece] = await cut(t, [mm(500)]);
    const gone = await t.cuts.remove(actor, piece!.id, { reason: 'bent', damaged: 'BROKEN' });
    expect(gone.status).toBe('SCRAPPED');
    expect((await t.repo.damagedBetween()).map((p) => p.damaged?.reason)).toEqual(['BROKEN']);
    expect((await t.cuts.undoDamage(actor, piece!.id)).status).toBe('AVAILABLE');
    expect(await t.repo.damagedBetween()).toEqual([]);
    await expect(t.cuts.undoDamage(actor, piece!.id)).rejects.toThrow(/not marked damaged/);
  });
});
