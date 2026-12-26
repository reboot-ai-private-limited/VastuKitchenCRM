import { cutFromFeet, cutsFrom, cutToFeet, formatSize, leftoversOf, sheetSizeFromName } from '@vastu/contracts';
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
    ...base, name: 'Board 8*6', unitId: unit.id, canBeCut: true, cutType: 'SHEET', openingLocationId: rack.id,
    variants: [{ ...plain, code: 'BD-86', length: 8, width: 6, openingQuantity: 3 }],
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

const sheet = { length: 8, width: 6 };

async function order(t: T, quantity: number, cutLength: number, cutWidth: number) {
  const so = await t.sales.create(actor, {
    customer: { id: 'c1', name: 'Mehta', phone: null, address: null }, projectId: null, deliveryDate: null, note: null,
    lines: [{ variantId: t.v, quantity, cutLength, cutWidth, freeQuantity: 0, unitPrice: 2000, discountPercent: 0, gstPercent: null }],
  });
  const c = await t.sales.confirm(actor, so.id);
  return t.sales.getDelivery(c.deliveries[0]!.id);
}
const sizes = (t: T) => t.repo.rows.filter((r) => r.status === 'AVAILABLE').map((r) => [r.length, r.width]);

describe('sizes', () => {
  it('keeps feet and inches as typed', () => {
    expect(formatSize({ length: cutToFeet(49, 'in') })).toBe('4 ft 1 in');
    expect(cutFromFeet(cutToFeet(1, 'm'), 'm')).toBe(1);
  });

  it('reads a sheet size from a name, not the thickness', () => {
    expect(sheetSizeFromName('BOILO BOARD_ASH GREY_12MM_8*6_VC 04_1113')).toEqual({ length: 8, width: 6 });
    expect(sheetSizeFromName('PLY 6x2 18MM')).toEqual({ length: 6, width: 2 });
    expect(sheetSizeFromName('SCREW 8*40mm')).toBeNull();
    expect(sheetSizeFromName('4" LEG')).toBeNull();
  });

  it('counts pieces either way round and says what is left', () => {
    expect(cutsFrom(sheet, { length: 4, width: 4 })).toBe(2);
    expect(cutsFrom(sheet, { length: 3, width: 4 })).toBe(4);
    expect(leftoversOf(sheet, { length: 4, width: 4 }, 1)).toEqual([{ length: 4, width: 6 }, { length: 4, width: 2 }]);
    expect(leftoversOf(sheet, { length: 4, width: 4 }, 2)).toEqual([{ length: 8, width: 2 }]);
  });
});

describe('selling from a sheet', () => {
  it('keeps the leftovers and uses the smallest one that fits next time', async () => {
    const t = await setup();
    const d = await order(t, 1, 4, 4);
    expect(d.lines[0]).toMatchObject({ cutLength: 4, cutWidth: 4 });
    await t.sales.validateDelivery(actor, d.id, { lines: [{ lineId: d.lines[0]!.id, quantity: 1 }] });
    expect(await t.onHand()).toBe(2);
    expect(sizes(t)).toEqual([[4, 6], [4, 2]]);

    const next = await order(t, 1, 2, 3);
    expect(next.lines[0]!.pieces.map((p) => [p.length, p.width])).toEqual([[4, 2]]);
    await t.sales.validateDelivery(actor, next.id, { lines: [{ lineId: next.lines[0]!.id, quantity: 1 }] });
    expect(await t.onHand()).toBe(2);
    expect(sizes(t)).toEqual([[4, 6], [1, 2]]);
  });

  it('saves the leftovers staff found, but never more than the sheet gives', async () => {
    const t = await setup();
    const d = await order(t, 1, 4, 4);
    const lineId = d.lines[0]!.id;
    const [preview] = await t.sales.offcutPreview(d.id, { lines: [{ lineId, quantity: 1 }] });
    expect(preview!.offcuts.map((o) => [o.length, o.width])).toEqual([[4, 6], [4, 2]]);
    const send = (offcuts: { length: number; width: number }[]) =>
      t.sales.validateDelivery(actor, d.id, { lines: [{ lineId, quantity: 1, offcuts: offcuts.map((o) => ({ ...o, locationId: t.rack })) }] });
    await expect(send([{ length: 8, width: 6 }])).rejects.toThrow('more than what the sheets can give');
    await send([{ length: 4, width: 6 }]);
    expect(sizes(t)).toEqual([[4, 6]]);
  });

  it('refuses a cut bigger than the sheet, or with one side', async () => {
    const t = await setup();
    await expect(order(t, 1, 7, 7)).rejects.toThrow('cannot be cut to 7 ft × 7 ft');
    await expect(t.cuts.plan({ variantId: t.v, length: 4, count: 1 })).rejects.toThrow('No size');
    expect(await t.cuts.plan({ variantId: t.v, length: 4, width: 3, count: 5 })).toMatchObject({ bars: 2, barLength: 8, barWidth: 6 });
  });
});

describe('a sheet leftover', () => {
  it('is cut into what was used and the pieces left', async () => {
    const t = await setup();
    const [p] = await t.cuts.create(actor, { source: 'CUT', variantId: t.v, locationId: t.rack, barLocationId: t.rack, deliveryId: null, lengths: [4], widths: [6], note: null });
    await expect(t.cuts.recut(actor, p!.id, { used: 5, usedWidth: 5, split: [], note: null })).rejects.toThrow('only 4 ft × 6 ft');
    const left = await t.cuts.recut(actor, p!.id, { used: 4, usedWidth: 2, split: [2, 2], splitWidths: [4, 4], note: null });
    expect(left).toMatchObject({ length: 2, width: 4 });
    expect(sizes(t)).toEqual([[2, 4], [2, 4]]);
  });
});
