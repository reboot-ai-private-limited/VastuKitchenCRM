import { planImport } from '../../domain/stockImport.js';
import { UnitMigrationService } from './migrateUnits.usecases.js';
import { CreateMasterUseCase, UpdateMasterUseCase } from './masters.usecases.js';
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
  const productRepo = new FakeProducts();
  const products = new ProductService({
    products: productRepo, masters, engine, users, audit, now,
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
  return { productRepo, engine, masters, products, sales, salesRepo, returnRepo, cuts, returns, repo, productId: p.id, unit: unit.id, rack: rack.id, v, onHand };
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

describe('the unit decides cutting', () => {
  async function fresh() {
    const t = await setup();
    const masters = t.masters;
    const sheetUnit = await masters.create({ ...blank, kind: 'unit', name: 'Sheet', shortName: 'sheet', cutType: 'SHEET' });
    if (!sheetUnit.ok) throw new Error('setup');
    const made = await t.products.create(actor, {
      ...base, name: 'Ply', unitId: sheetUnit.master.id, openingLocationId: null,
      variants: [{ ...plain, code: 'PLY', openingQuantity: 0 }],
    });
    return { ...t, sheetUnit: sheetUnit.master.id, made };
  }

  it('follows the unit, waits for a size, and can be overridden', async () => {
    const t = await fresh();
    expect(t.made).toMatchObject({ cutRule: 'UNIT', canBeCut: true, cutType: 'SHEET', sizeMissing: true });
    expect((await t.products.list({ page: 1, pageSize: 25, sortOrder: 'asc', lowOnly: false, includeArchived: false, sizeMissing: true })).items.map((p) => p.name)).toEqual(['Ply']);
    const v = t.made.variants[0]!;
    // A sheet with only one side filled in is not taken for a bar.
    await t.products.update(actor, t.made.id, { variants: [{ ...plain, id: v.id, code: 'PLY', length: 8 }] });
    expect((await t.products.variantInfo([v.id])).get(v.id)!.cutLength).toBeNull();
    const off = await t.products.update(actor, t.made.id, { cutRule: 'NONE' });
    expect(off).toMatchObject({ canBeCut: false, sizeMissing: false });
    expect(await t.products.followUnit(actor, t.sheetUnit)).toEqual([]);
    expect((await t.products.get(t.made.id)).canBeCut).toBe(false);
  });

  it('changes with the unit, except for stock already being cut', async () => {
    const t = await fresh();
    await t.masters.update(t.sheetUnit, { cutType: null });
    expect(await t.products.followUnit(actor, t.sheetUnit)).toEqual([]);
    expect((await t.products.get(t.made.id)).canBeCut).toBe(false);

    await t.masters.update(t.sheetUnit, { cutType: 'SHEET' });
    await t.products.followUnit(actor, t.sheetUnit);
    const v = t.made.variants[0]!;
    await t.products.update(actor, t.made.id, { variants: [{ ...plain, id: v.id, code: 'PLY', length: 8, width: 6 }] });
    await t.cuts.create(actor, { source: 'LEFTOVER', variantId: v.id, locationId: t.rack, barLocationId: null, deliveryId: null, lengths: [4], widths: [2], note: null });
    await t.masters.update(t.sheetUnit, { cutType: null });
    expect(await t.products.followUnit(actor, t.sheetUnit)).toEqual(['Ply']);
    await expect(t.products.update(actor, t.made.id, { cutRule: 'NONE' })).rejects.toThrow('cannot change yet');
  });
});

describe('box packs', () => {
  it('counts pieces, prices by the box, and keeps the box size of a saved line', async () => {
    const t = await setup();
    const unit = async (name: string) => {
      const made = await t.masters.create({ ...blank, kind: 'unit', name, shortName: name.toLowerCase() });
      if (!made.ok) throw new Error('setup');
      return made.master.id;
    };
    const pcs = await unit('Pcs');
    const box = await unit('Box');
    const made = await t.products.create(actor, {
      ...base, name: 'Screw', unitId: pcs, priceUnitId: box, openingLocationId: t.rack, salePrice: 200,
      variants: [{ ...plain, code: 'SCR', packs: [{ unitId: box, size: 400 }], openingQuantity: 800 }],
    });
    const variantId = made.variants[0]!.id;
    const line = { variantId, quantity: 300, freeQuantity: 0, unitPrice: 200, discountPercent: 0, gstPercent: 0 };
    const order = { customer: { id: 'c1', name: 'A', phone: null, address: null }, projectId: null, deliveryDate: null, note: null };
    const so = await t.sales.create(actor, { ...order, lines: [line] });
    // 300 of a 400 box at 200 a box.
    expect(so.lines[0]).toMatchObject({ per: 400, perName: 'Box', amount: 150, label: 'Screw · price per Box of 400' });
    const variant = { ...plain, id: variantId, code: 'SCR' };
    await t.products.update(actor, made.id, { variants: [{ ...variant, packs: [{ unitId: box, size: 500 }] }] });
    expect((await t.sales.update(actor, so.id, { lines: [line] })).lines[0]).toMatchObject({ per: 400, amount: 150 });
    await expect(t.products.update(actor, made.id, { cutRule: 'LENGTH', variants: [{ ...variant, length: 8 }] })).rejects.toThrow('not both');
  });
});

describe('size fields', () => {
  it('make the label, separate thicknesses, and survive a save that leaves them out', async () => {
    const t = await setup();
    const sheet = { ...plain, length: 8, width: 6, openingQuantity: 0 };
    const made = await t.products.create(actor, {
      ...base, name: 'MDF', unitId: '', openingLocationId: null, canBeCut: true, cutType: 'SHEET',
      variants: [{ ...sheet, code: 'M12', thickness: 12 }, { ...sheet, code: 'M18', thickness: 18 }],
    });
    const [thin, thick] = made.variants;
    expect((await t.products.variantInfo([thin!.id])).get(thin!.id)!.label).toBe('MDF · 8 × 6 ft × 12 mm');
    // An 18 mm board is not the same material as a 12 mm one.
    expect(await t.products.sameKind(thin!.id)).toEqual([thin!.id]);
    const saved = await t.products.update(actor, made.id, {
      variants: [{ ...plain, id: thin!.id, code: 'M12' }, { ...plain, id: thick!.id, code: 'M18' }],
    });
    expect(saved.variants.map((v) => v.thickness)).toEqual([12, 18]);
    expect(await t.products.colors()).toEqual([]);
  });
});

describe('moving old products to units, sizes and boxes', () => {
  it('previews, applies once, and changes nothing the second time', async () => {
    const t = await setup();
    const unit = async (name: string, shortName: string) => {
      const made = await t.masters.create({ ...blank, kind: 'unit', name, shortName });
      if (!made.ok) throw new Error('setup');
      return made.master.id;
    };
    const set = await unit('Set', 'set');
    const box = await unit('Box', 'box');
    const make = (name: string, unitId: string, opening: number) =>
      t.products.create(actor, {
        ...base, name, unitId, openingLocationId: t.rack, cutRule: 'UNIT',
        variants: [{ ...plain, code: name.slice(0, 3), openingQuantity: opening }],
      });
    await make('BOARD TEAK 8*6 18MM', set, 3);
    await make('HW_TANDEM 20*8', set, 5);
    await make('SCREW', box, 2);
    const audit = { record: async () => undefined } as never;
    const service = new UnitMigrationService({
      products: t.products,
      repo: t.productRepo,
      masters: t.masters,
      engine: t.engine,
      sales: t.salesRepo,
      purchases: { incomingByVariant: async () => new Map() },
      createMaster: new CreateMasterUseCase(t.masters, audit),
      updateMaster: new UpdateMasterUseCase(t.masters, audit, (a, id) => t.products.followUnit(a, id)),
      now: () => new Date(),
    });
    const rows = await service.preview();
    expect(rows.find((r) => r.item.startsWith('BOARD'))).toMatchObject({ unit: 'Sheet', length: 8, width: 6, thickness: 18 });
    expect(rows.find((r) => r.item.startsWith('HW'))).toMatchObject({ unit: 'Set', length: null, thickness: null });
    const screw = rows.find((r) => r.item === 'SCREW')!;
    Object.assign(screw, { unit: 'pcs', packUnit: 'Box', packSize: 400 });

    const first = await service.apply(actor, rows);
    expect(first.skipped).toEqual([]);
    expect(first.converted).toEqual(['SCREW']);
    const get = async (name: string) => (await t.products.list({ page: 1, pageSize: 25, sortOrder: 'asc', lowOnly: false, includeArchived: false, search: name })).items.find((p) => p.name === name)!;
    expect(await get('BOARD TEAK 8*6 18MM')).toMatchObject({ unitName: 'Sheet', canBeCut: true, cutType: 'SHEET', sizeMissing: false });
    expect((await get('SCREW')).onHand).toBe(800);

    expect(await service.apply(actor, rows)).toEqual({ changed: [], converted: [], skipped: [] });
    expect((await get('SCREW')).onHand).toBe(800);
  });
});

describe('import with box and size columns', () => {
  it('keeps boxed stock in pieces and reads the size', () => {
    const { products } = planImport([
      { line: 2, values: { ITEM: 'Screw', UNIT: 'BOX', PACK_SIZE: 400, CLOSE_STK: 2, MIN_LEVEL: 1 } },
      { line: 3, values: { ITEM: 'Board', UNIT: 'SHEET', LENGTH_FT: 8, WIDTH_FT: 6, THICKNESS_MM: 18, CLOSE_STK: 3 } },
    ]);
    expect(products[0]).toMatchObject({ unit: 'Pieces', minLevel: 400, variants: [{ packSize: 400 }] });
    expect([...products[0]!.variants[0]!.stock.values()][0]!.quantity).toBe(800);
    expect(products[1]!.variants[0]).toMatchObject({ length: 8, width: 6, thickness: 18, packSize: null });
  });
});

describe('unit families', () => {
  it('keeps stock units, shows what was typed, and takes several packs', async () => {
    const t = await setup();
    const unit = async (name: string, shortName: string, extra: { family?: 'LENGTH' | 'WEIGHT'; factor?: number } = {}) => {
      const made = await t.masters.create({ ...blank, kind: 'unit', name, shortName, ...extra });
      if (!made.ok) throw new Error('setup');
      return made.master.id;
    };
    const m = await unit('Metre', 'm', { family: 'LENGTH', factor: 1000 });
    const ft = await unit('Foot', 'ft', { family: 'LENGTH', factor: 304.8 });
    const roll = await unit('Roll', 'roll');
    const box = await unit('Carton', 'ctn');
    const edge = { ...base, name: 'Edge band', unitId: m, openingLocationId: null, salePrice: 50 };
    const kind = { ...plain, code: 'EDGE', openingQuantity: 0 };
    await expect(t.products.create(actor, { ...edge, variants: [{ ...kind, packs: [{ unitId: ft, size: 0.3 }] }] })).rejects.toThrow('already converts');
    const made = await t.products.create(actor, { ...edge, variants: [{ ...kind, packs: [{ unitId: roll, size: 50 }, { unitId: box, size: 500 }] }] });
    const variantId = made.variants[0]!.id;
    expect((await t.products.variantInfo([variantId])).get(variantId)!.choices).toEqual([
      { name: 'ft', size: 0.3048 },
      { name: 'Roll', size: 50 },
      { name: 'Carton', size: 500 },
    ]);
    const order = { customer: { id: 'c1', name: 'A', phone: null, address: null }, projectId: null, deliveryDate: null, note: null };
    const line = { variantId, quantity: 3.048, freeQuantity: 0, unitPrice: 50, discountPercent: 0, gstPercent: 0, entry: { name: 'ft', size: 0.3048 } };
    const so = await t.sales.create(actor, { ...order, lines: [line] });
    expect(so.lines[0]).toMatchObject({ quantity: 3.048, per: 1, amount: 152, label: 'Edge band · 10 ft (3.048 m)' });
    // An older app sends no unit: the line keeps it while the quantity is the same.
    const { entry: _entry, ...old } = line;
    expect((await t.sales.update(actor, so.id, { lines: [old] })).lines[0]!.entry).toEqual(line.entry);
    expect((await t.sales.update(actor, so.id, { lines: [{ ...old, quantity: 4 }] })).lines[0]!.entry).toBeNull();
    await expect(t.sales.update(actor, so.id, { lines: [{ ...line, entry: { name: 'ft', size: 2 } }] })).rejects.toThrow('not a unit');
  });
});

describe('sizes in any unit', () => {
  it('shows the size as typed, and cuts from it in feet', async () => {
    const t = await setup();
    const board = await t.products.create(actor, {
      ...base, name: 'Ply', unitId: '', openingLocationId: null, canBeCut: true, cutType: 'SHEET',
      variants: [{ ...plain, code: 'PLY-MM', length: 2438.4, width: 1219.2, height: 18, sizeUnit: 'mm', openingQuantity: 0 }],
    });
    const id = board.variants[0]!.id;
    const info = (await t.products.variantInfo([id])).get(id)!;
    expect(info.label).toBe('Ply · 2438.4 × 1219.2 × 18 mm');
    expect([info.cutLength, info.cutWidth]).toEqual([8, 4]);
  });
});
