import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FakeAudit, FakeEngine, FakeMasters, FakeProducts } from '../testing/fakes.js';
import { InsightsService } from './insights.usecases.js';
import { ProductService } from './products.usecases.js';

const actor = { id: 'u1', role: 'ADMIN' };
const blank = { shortName: null, address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null } as const;
const DAY = 86_400_000;
const NOW = new Date('2026-12-21T10:00:00Z');

async function setup() {
  const masters = new FakeMasters();
  const make = async (input: Parameters<FakeMasters['create']>[0]) => {
    const made = await masters.create(input);
    if (!made.ok) throw new Error('setup');
    return made.master.id;
  };
  const unitId = await make({ ...blank, kind: 'unit', name: 'Pieces', shortName: 'pcs' });
  const main = await make({ ...blank, kind: 'warehouse', name: 'Main', shortName: 'MAIN' });
  const site = await make({ ...blank, kind: 'warehouse', name: 'Site', shortName: 'SITE' });
  const loc = (name: string, warehouseId: string, parentId: string | null = null) =>
    make({ ...blank, kind: 'location', name, warehouseId, parentId, locationType: 'INTERNAL' });
  const rack = await loc('Rack 1', main);
  const shelf = await loc('Shelf A', main, rack);
  const empty = await loc('Rack 2', main);
  const gone = await loc('Old rack', main);
  await masters.update(gone, { archived: true });
  const yard = await loc('Yard', site);

  let now = new Date(NOW.getTime() - 120 * DAY);
  const engine = new FakeEngine();
  const repo = new FakeProducts();
  const products = new ProductService({
    products: repo,
    masters,
    engine,
    users: { find: async () => [] },
    audit: new FakeAudit(),
    now: () => now,
    storage: { rootFolder: 'root', imageUrls: () => ({ url: '', thumbUrl: '' }) } as unknown as StoragePort,
  });
  const add = async (name: string, costPrice: number | null, minLevel: number, at: string, qty: number) => {
    const p = await products.create(actor, {
      name, categoryId: null, unitId, gstId: null, vendorId: null, minLevel, salePrice: null, costPrice, image: null,
      openingLocationId: at,
      variants: [{ code: name, brandId: null, size: null, color: null, dimension: null, salePrice: null, costPrice: null, image: null, openingQuantity: qty }],
    });
    return { productId: p.id, variantId: p.variants[0]!.id };
  };
  // Came in 120 days ago and never used.
  const ply = await add('Plywood', 1000, 0, shelf, 4);
  const glue = await add('Glue', null, 5, yard, 3);
  now = new Date(NOW.getTime() - 10 * DAY);
  const hinge = await add('Hinge', 50, 10, rack, 100);
  const move = (type: 'DELIVERY' | 'TRANSFER', qty: number, from: string | null, to: string | null) =>
    engine.applyMove({ ...hinge, type, qty, fromLocationId: from, toLocationId: to, note: null, byId: null, at: now });
  await move('DELIVERY', 20, rack, null);
  await move('TRANSFER', 30, rack, yard);

  const insights = new InsightsService({ products, repo, masters, engine, now: () => NOW });
  const run = (o: { warehouseId?: string; money?: boolean } = {}) => insights.analytics({ days: 30, money: true, ...o });
  return { insights, run, main, site, rack, shelf, empty, gone, yard, ply, glue, hinge };
}

describe('rack view', () => {
  it('lists every location under its warehouse, with what sits in each', async () => {
    const s = await setup();
    const { warehouses } = await s.insights.rackBoard();
    expect(warehouses.map((w) => w.name)).toEqual(['Main', 'Site']);
    const main = warehouses[0]!.locations;
    // The archived rack holds nothing, so it is not shown.
    expect(main.map((l) => l.path)).toEqual(['MAIN/Rack 1', 'MAIN/Rack 2', 'MAIN/Rack 1/Shelf A']);
    expect(main.find((l) => l.id === s.shelf)).toMatchObject({ parentId: s.rack, items: [{ code: 'Plywood', quantity: 4 }] });
    expect(main.find((l) => l.id === s.empty)!.items).toEqual([]);
    expect(warehouses[1]!.locations[0]!.items.map((i) => i.code)).toEqual(['Glue', 'Hinge']);
  });
});

describe('stock analytics', () => {
  it('values stock at cost, and says which items have none', async () => {
    const s = await setup();
    const a = await s.run();
    expect(a.totals).toMatchObject({ value: 4 * 1000 + 80 * 50, inStock: 3, noCost: 1 });
    expect(a.noCostItems.map((i) => i.code)).toEqual(['Glue']);
    expect(a.byWarehouse.map((w) => [w.name, w.value])).toEqual([['Main', 6500], ['Site', 1500]]);
  });

  it('gives no rupees to someone who may not see money, and counts movements instead', async () => {
    const s = await setup();
    const a = await s.run({ money: false });
    expect(a.totals.value).toBeNull();
    expect(a.byWarehouse.every((w) => w.value === null)).toBe(true);
    expect(a.ageing.items.every((i) => i.value === null)).toBe(true);
    // The hinges coming in and being delivered; the transfer stays inside and counts as neither.
    expect(a.movement.periods.reduce((n, p) => n + p.in, 0)).toBe(1);
    expect(a.movement.periods.reduce((n, p) => n + p.out, 0)).toBe(1);
  });

  it('counts a transfer between warehouses for the warehouse picked', async () => {
    const s = await setup();
    const a = await s.run({ warehouseId: s.site, money: false });
    expect(a.movement.periods.reduce((n, p) => n + p.in, 0)).toBe(1);
    expect(a.totals.inStock).toBe(2);
  });

  it('ages from the last use, else from when it came in', async () => {
    const s = await setup();
    const a = await s.run();
    expect(a.ageing.items.map((i) => [i.code, i.days, i.neverUsed])).toEqual([
      ['Glue', 120, true],
      ['Plywood', 120, true],
      ['Hinge', 10, false],
    ]);
    expect(a.ageing.buckets.map((b) => b.items)).toEqual([1, 0, 0, 2]);
    expect(a.totals).toMatchObject({ old: 2, oldValue: 4000 });
    expect(a.topMoving).toMatchObject([{ code: 'Hinge', times: 1 }]);
  });

  it('lists what to order by the minimum level', async () => {
    const s = await setup();
    const a = await s.run();
    expect(a.health).toMatchObject({ ok: 2, low: 1, out: 0, toOrder: [{ name: 'Glue', level: 'LOW', onHand: 3 }] });
  });
});
