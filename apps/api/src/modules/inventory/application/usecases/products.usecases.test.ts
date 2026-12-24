import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FakeAudit, FakeEngine, FakeMasters, FakeProducts } from '../testing/fakes.js';
import { ProductService } from './products.usecases.js';

const actor = { id: 'u1', role: 'ADMIN' };

async function setup() {
  const masters = new FakeMasters();
  const wh = await masters.create({ kind: 'warehouse', name: 'Main', shortName: 'MAIN', address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null });
  if (!wh.ok) throw new Error('setup');
  const rack = await masters.create({ kind: 'location', name: 'Rack 1', shortName: null, address: null, percent: null, gstin: null, phone: null, warehouseId: wh.master.id, locationType: 'INTERNAL' });
  const unit = await masters.create({ kind: 'unit', name: 'Pieces', shortName: 'pcs', address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null });
  if (!rack.ok || !unit.ok) throw new Error('setup');
  const audit = new FakeAudit();
  const engine = new FakeEngine();
  const deleted: string[] = [];
  const storage = {
    rootFolder: 'root',
    imageUrls: (id: string) => ({ url: `u/${id}`, thumbUrl: `t/${id}` }),
    deleteAsset: async (id: string) => void deleted.push(id),
  } as unknown as StoragePort;
  const service = new ProductService({
    products: new FakeProducts(),
    masters,
    engine,
    storage,
    users: { find: async (ids) => ids.map((id) => ({ id, name: 'Asha' })) },
    audit,
    now: () => new Date('2026-12-19T10:00:00Z'),
  });
  return { service, deleted, audit, engine, rack: rack.master.id, unit: unit.master.id };
}

const variant = (code: string, openingQuantity = 0) => ({
  code,
  brandId: null,
  size: null,
  color: null,
  dimension: null,
  salePrice: null,
  costPrice: null,
  image: null,
  openingQuantity,
});

describe('products and stock', () => {
  it('adds a product with variants and counts the opening stock in', async () => {
    const t = await setup();
    const p = await t.service.create(actor, {
      name: 'Hinge',
      categoryId: null,
      unitId: t.unit,
      gstId: null,
      vendorId: null,
      minLevel: 5,
      salePrice: 100,
      costPrice: null,
      image: null,
      variants: [variant('HNG-1', 20), variant('HNG-2', 0)],
      openingLocationId: t.rack,
    });
    expect(p.onHand).toBe(20);
    expect(p.level).toBe('OK');
    expect(p.variants.map((v) => v.effectiveSalePrice)).toEqual([100, 100]);
    expect((await t.service.stockAt(p.id))[0]?.location).toBe('MAIN/Rack 1');
    expect(t.audit.lines.map((l) => l.action)).toEqual(['product.create']);
  });

  it('deletes pictures from storage: a discarded upload, and one a save replaced', async () => {
    const t = await setup();
    const a = 'root/inventory/products/a';
    const b = 'root/inventory/products/b';
    await expect(t.service.discardUpload('elsewhere/x')).rejects.toThrow(/not uploaded/);
    await t.service.discardUpload(a);
    expect(t.deleted).toEqual([a]);
    const body = { name: 'A', categoryId: null, unitId: t.unit, gstId: null, vendorId: null, minLevel: 0, salePrice: null, costPrice: null, image: { publicId: a }, variants: [variant('P1')], openingLocationId: null };
    const made = await t.service.create(actor, body as never);
    await expect(t.service.discardUpload(a)).rejects.toThrow(/in use/);
    await t.service.update(actor, made.id, { image: { publicId: b } } as never);
    expect(t.deleted).toEqual([a, a]);
    await t.service.update(actor, made.id, { image: null });
    expect(t.deleted).toEqual([a, a, b]);
  });

  it('a product with no kinds gets a code from its name, and the next number when taken', async () => {
    const t = await setup();
    const body = { name: 'Chimney 60 cm', categoryId: null, unitId: t.unit, gstId: null, vendorId: null, minLevel: 0, salePrice: null, costPrice: null, image: null, variants: [{ ...variant('X'), code: undefined }], openingLocationId: null };
    const a = await t.service.create(actor, body as never);
    const b = await t.service.create(actor, body as never);
    expect(a.variants[0]!.code).toBe('CHIMNEY-60-CM');
    expect(b.variants[0]!.code).toBe('CHIMNEY-60-CM-2');
  });

  it('refuses a code that another variant already uses', async () => {
    const t = await setup();
    const body = { name: 'A', categoryId: null, unitId: t.unit, gstId: null, vendorId: null, minLevel: 0, salePrice: null, costPrice: null, image: null, variants: [variant('DUP')], openingLocationId: null };
    await t.service.create(actor, body);
    await expect(t.service.create(actor, { ...body, name: 'B' })).rejects.toThrow(/already used/);
  });

  it('records a recount as the difference, with who and why', async () => {
    const t = await setup();
    const p = await t.service.create(actor, {
      name: 'Screw', categoryId: null, unitId: t.unit, gstId: null, vendorId: null, minLevel: 0, salePrice: null, costPrice: null, image: null,
      variants: [variant('SCR-1', 10)], openingLocationId: t.rack,
    });
    const variantId = p.variants[0]!.id;
    const move = await t.service.count(actor, { variantId, locationId: t.rack, counted: 7, note: 'Damaged' });
    expect(move).toMatchObject({ type: 'COUNT', quantity: 3, fromLocation: 'MAIN/Rack 1', toLocation: null, balanceAfter: 7 });
    expect((await t.service.get(p.id)).onHand).toBe(7);
    expect(await t.service.count(actor, { variantId, locationId: t.rack, counted: 7, note: 'Again' })).toBeNull();
    expect(t.audit.lines.at(-1)?.action).toBe('stock.count');
  });

  it('flags low and out of stock against the minimum level', async () => {
    const t = await setup();
    const make = (name: string, code: string, open: number) =>
      t.service.create(actor, {
        name, categoryId: null, unitId: t.unit, gstId: null, vendorId: null, minLevel: 5, salePrice: null, costPrice: null, image: null,
        variants: [variant(code, open)], openingLocationId: t.rack,
      });
    await make('Plenty', 'P-1', 50);
    await make('Few', 'F-1', 3);
    await make('None', 'N-1', 0);
    const low = await t.service.list({ page: 1, pageSize: 20, sortOrder: 'asc', lowOnly: true, includeArchived: false });
    expect(low.items.map((i) => `${i.name}:${i.level}`).sort()).toEqual(['Few:LOW', 'None:OUT']);
  });

  it('rejects a picture that was not uploaded for a product', async () => {
    const t = await setup();
    await expect(
      t.service.create(actor, {
        name: 'X', categoryId: null, unitId: t.unit, gstId: null, vendorId: null, minLevel: 0, salePrice: null, costPrice: null,
        image: { publicId: 'root/projects/abc/photo' }, variants: [variant('X-1')], openingLocationId: null,
      }),
    ).rejects.toThrow(/not uploaded for a product/);
  });
});

describe('marking products that can be cut', () => {
  it('sets the lengths on many at once, and changes nothing when one size has none', async () => {
    const t = await setup();
    const make = (name: string, codes: string[]) =>
      t.service.create(actor, {
        name, categoryId: null, unitId: t.unit, gstId: null, vendorId: null, minLevel: 0,
        salePrice: null, costPrice: null, image: null, openingLocationId: null, variants: codes.map((c) => variant(c)),
      });
    const pipe = await make('Pipe', ['P-1']);
    const rod = await make('Rod', ['R-1', 'R-2']);
    const item = (p: typeof pipe, n: number) => ({ productId: p.id, lengths: p.variants.slice(0, n).map((v) => ({ variantId: v.id, length: 12 })) });
    await expect(t.service.markCuttable(actor, { items: [item(pipe, 1), item(rod, 1)] })).rejects.toThrow(/length/);
    expect((await t.service.get(pipe.id)).canBeCut).toBe(false);
    expect(await t.service.markCuttable(actor, { items: [item(pipe, 1), item(rod, 2)] })).toEqual({ marked: 2 });
    expect((await t.service.cuttableSizes()).map((s) => [s.code, s.length])).toEqual([['P-1', 12], ['R-1', 12], ['R-2', 12]]);
  });
});
