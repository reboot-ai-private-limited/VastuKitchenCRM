import { auditPriority, createDamageBodySchema } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { Damage, DamageRepositoryPort, NewDamage } from '../../domain/damage.entity.js';
import type { ReturnRepositoryPort, StockReturn } from '../../domain/return.entity.js';
import { FakeAudit, FakeCutPieces, FakeEngine, FakeMasters, FakeProducts } from '../testing/fakes.js';
import { DamageService } from './damage.usecases.js';
import { ProductService } from './products.usecases.js';

class FakeDamages implements DamageRepositoryPort {
  rows: Damage[] = [];
  async create(i: NewDamage) {
    const d = { ...i, id: `d${this.rows.length + 1}`, undoneAt: null, undoneById: null };
    this.rows.push(d);
    return d;
  }
  async find(id: string) {
    return this.rows.find((d) => d.id === id) ?? null;
  }
  async findByRequest(requestId: string) {
    return this.rows.find((d) => d.requestId === requestId) ?? null;
  }
  async standing(f: { from?: Date | undefined; to?: Date | undefined }) {
    return this.rows.filter((d) => !d.undoneAt && (!f.from || d.at >= f.from) && (!f.to || d.at < f.to));
  }
  async claimUndo(id: string, byId: string, at: Date) {
    const d = this.rows.find((x) => x.id === id && !x.undoneAt);
    if (!d) return null;
    d.undoneAt = at;
    d.undoneById = byId;
    return d;
  }
  async releaseUndo() {}
  async photoInUse() {
    return false;
  }
}

const actor = { id: 'u1', role: 'ADMIN' };
const blank = { shortName: null, address: null, percent: null, gstin: null, phone: null, warehouseId: null, locationType: null } as const;
const NOW = new Date('2026-12-19T10:00:00Z');
const q = { page: 1, pageSize: 20 };

async function setup() {
  const masters = new FakeMasters();
  const wh = await masters.create({ ...blank, kind: 'warehouse', name: 'Main', shortName: 'MAIN' });
  if (!wh.ok) throw new Error('setup');
  const rack = await masters.create({ ...blank, kind: 'location', name: 'Rack 1', warehouseId: wh.master.id, locationType: 'INTERNAL' });
  if (!rack.ok) throw new Error('setup');
  const unit = await masters.create({ ...blank, kind: 'unit', name: 'Pieces', shortName: 'pcs' });
  if (!unit.ok) throw new Error('setup');
  const audit = new FakeAudit();
  const engine = new FakeEngine();
  const users = { find: async (ids: string[]) => ids.map((id) => ({ id, name: 'Asha' })) };
  const now = () => NOW;
  const storage = { rootFolder: 'root', imageUrls: () => ({ url: '', thumbUrl: '' }) } as unknown as StoragePort;
  const products = new ProductService({ products: new FakeProducts(), masters, engine, users, audit, now, storage });
  const p = await products.create(actor, {
    name: 'Hinge', categoryId: null, unitId: unit.master.id, gstId: null, vendorId: null, minLevel: 0,
    salePrice: null, costPrice: 50, image: null, openingLocationId: rack.master.id,
    variants: [{ code: 'H-1', brandId: null, size: null, color: null, dimension: null, salePrice: null, costPrice: null, image: null, openingQuantity: 20 }],
  });
  const returned: StockReturn[] = [];
  const returnRepo = { withDamage: async () => returned } as unknown as ReturnRepositoryPort;
  const repo = new FakeDamages();
  const cutRepo = new FakeCutPieces();
  const damages = new DamageService({ cutRepo, repo, returnRepo, products, engine, masters, storage, users, audit, now });
  const v = p.variants[0]!.id;
  const onHand = async () => (await engine.levels([v])).get(v)!.onHand;
  const body = (extra: object = {}) => createDamageBodySchema.parse({ variantId: v, locationId: rack.master.id, quantity: 3, reason: 'BROKEN', ...extra });
  return { damages, cutRepo, engine, audit, repo, returned, v, productId: p.id, onHand, body };
}

describe('damaged stock', () => {
  it('takes the units out of stock and records who and why', async () => {
    const t = await setup();
    await t.damages.create(actor, t.body({ note: 'fell off the shelf' }));
    expect(await t.onHand()).toBe(17);
    const line = t.audit.lines.at(-1)!;
    expect(line).toMatchObject({ action: 'damage.create', entityLabel: 'Hinge (H-1) × 3 at MAIN/Rack 1' });
    const page = await t.damages.list(q, true);
    expect(page).toMatchObject({ total: 1, totalQuantity: 3, totalValue: 150 });
    expect(page.items[0]).toMatchObject({ source: 'WAREHOUSE', reason: 'Broken', note: 'fell off the shelf', value: 150 });
    expect((await t.damages.list(q, false)).totalValue).toBeNull();
  });

  it('refuses more than is free, and records a repeated request once', async () => {
    const t = await setup();
    await expect(t.damages.create(actor, t.body({ quantity: 21 }))).rejects.toThrow(/Only 20/);
    const body = t.body({ requestId: 'request-0001' });
    const [a, b] = [await t.damages.create(actor, body), await t.damages.create(actor, body)];
    expect(a.id).toBe(b.id);
    expect(await t.onHand()).toBe(17);
  });

  it('puts the stock back once on undo, and drops the entry from the list', async () => {
    const t = await setup();
    const { id } = await t.damages.create(actor, t.body());
    await t.damages.undo(actor, id);
    expect(await t.onHand()).toBe(20);
    await expect(t.damages.undo(actor, id)).rejects.toThrow(/already undone/);
    expect((await t.damages.list(q, true)).total).toBe(0);
  });

  it('adds damaged customer returns to the list and the per-variant total', async () => {
    const t = await setup();
    await t.damages.create(actor, t.body());
    t.returned.push({ id: 'r1', number: 'CRET/2026/0001', at: NOW, byId: 'u1', reason: 'arrived chipped', lines: [{ productId: t.productId, variantId: t.v, quantity: 5, damaged: 2, locationId: null }] } as unknown as StockReturn);
    const page = await t.damages.list(q, true);
    expect(page.totalQuantity).toBe(5);
    expect(page.items.find((i) => i.source === 'CUSTOMER_RETURN')).toMatchObject({ quantity: 2, returnNumber: 'CRET/2026/0001', reason: 'arrived chipped' });
    expect((await t.damages.byVariant(new Date(0), new Date('2027-01-01'))).get(t.v)).toEqual({ units: 5, pieces: 0 });
  });
});

describe('damaged cut pieces', () => {
  it('are listed and counted apart from full units', async () => {
    const t = await setup();
    const [piece] = await t.cutRepo.createMany([{ productId: t.productId, variantId: t.v, originalLength: 4, locationId: 'x' } as never]);
    await t.cutRepo.change(piece!.id, { length: 4, width: null, height: null, unit: 'ft' }, { status: 'SCRAPPED', damaged: { reason: 'WATER', note: 'leak', byId: 'u1', at: NOW } });
    const page = await t.damages.list(q, true);
    expect(page).toMatchObject({ totalQuantity: 0, totalPieces: 1 });
    expect(page.items[0]).toMatchObject({ source: 'CUT_PIECE', piece: { size: { length: 4 } }, reason: 'Water damage' });
    expect((await t.damages.byVariant(new Date(0), new Date('2027-01-01'))).get(t.v)).toEqual({ units: 0, pieces: 1 });
  });
});

describe('audit priority', () => {
  it('marks damage and recounts, and nothing else', () => {
    expect(auditPriority({ action: 'damage.create', after: null })).toBe('DAMAGE');
    expect(auditPriority({ action: 'stock.count', after: null })).toBe('RECOUNT');
    expect(auditPriority({ action: 'stock.manual_adjust', after: null })).toBe('RECOUNT');
    expect(auditPriority({ action: 'stock_return.create', after: { lines: [{ damaged: 1 }] } })).toBe('DAMAGE');
    expect(auditPriority({ action: 'stock_return.create', after: { lines: [{ damaged: 0 }] } })).toBeNull();
    expect(auditPriority({ action: 'stock.manual_out', after: null })).toBeNull();
  });
});
