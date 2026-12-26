import { describe, expect, it } from 'vitest';
import type { InventoryVariantStock } from '@/modules/inventory/inventory.public.js';
import type { ProjectBoq } from '../../domain/boq.entity.js';
import type { BoqActor, BoqRepositoryPort } from '../../domain/ports.js';
import { BoqService } from './boq.usecases.js';

const admin: BoqActor = { id: 'a1', role: 'ADMIN' };
const member: BoqActor = { id: 'm1', role: 'PRODUCTION' };
const outsider: BoqActor = { id: 'x1', role: 'DESIGNER' };

const stock = (id: string, over: Partial<InventoryVariantStock> = {}): InventoryVariantStock => ({
  variantId: id, productId: `p-${id}`, code: id.toUpperCase(), label: `Item ${id}`, unit: 'pcs', archived: false,
  onHand: 0, reserved: 0, free: 0, incoming: 0, vendorId: 'v1', vendorName: 'Vendor One', salePrice: 100, costPrice: 60, ...over,
});

function world(opts: { stocks: InventoryVariantStock[]; completed?: boolean; hasTodo?: boolean; plan?: { bars: number; fromPieces: number } }) {
  let completed = opts.completed ?? false;
  let boq: ProjectBoq = { projectId: 'p1', lines: [], orders: null, updatedById: null, updatedAt: null };
  const sos: unknown[] = [];
  const changed: string[] = [];
  let soState: { status: string; deliveries: { status: string; availability: string }[] } = { status: 'QUOTATION', deliveries: [] };
  const pos: { vendorId: string; lines: { variantId: string; quantity: number }[] }[] = [];
  const repo: BoqRepositoryPort = {
    get: async () => boq,
    saveLines: async (_p, lines, by, at) => { boq = { ...boq, lines, updatedById: by, updatedAt: at }; },
    saveOrders: async (_p, orders) => { if (boq.orders) return false; boq = { ...boq, orders }; return true; },
    clearOrders: async () => { boq = { ...boq, orders: null }; },
    plansCut: async () => false,
    projectsWith: async (ids) => (boq.lines.some((l) => ids.includes(l.variantId)) ? ['p1'] : []),
  };
  const svc = new BoqService({
    repo,
    projects: {
      access: async (actor) => {
        const isMember = actor.id === 'm1' || actor.id === 'a1';
        if (!isMember) throw new Error('not found');
        return { name: 'Mehta kitchen', customerId: 'c1', isMember };
      },
    },
    todos: { boqTodo: async () => (opts.hasTodo === false ? null : { id: 't1', completed }) },
    customers: { customer: async () => ({ id: 'c1', name: 'Mehta', phone: '98' }) },
    inventory: {
      stocks: async (ids) => opts.stocks.filter((s) => ids.includes(s.variantId)),
      search: async () => [],
      nearestSize: async (_id, length) => (length <= 20 ? { variantId: 'bar20', barLength: 20 } : null),
      planCutLengths: async (lines) => lines.map(() => opts.plan ?? { bars: 0, fromPieces: 0 }),
      createSalesQuotation: async (_a, body) => { sos.push(body); return { id: 'so1', number: 'SO-1', status: 'QUOTATION' } as never; },
      createPurchaseQuotation: async (_a, body) => { pos.push(body as never); return { id: `po${pos.length}`, number: `PO-${pos.length}`, status: 'QUOTATION', vendor: { name: 'V' } } as never; },
      salesOrder: async (id) => ({ id, number: 'SO-1', ...soState }) as never,
      purchaseOrder: async (id) => ({ id, number: 'PO', status: 'QUOTATION', vendor: { name: 'Vendor One' } }) as never,
    },
    onChanged: async (id) => { changed.push(id); },
    now: () => new Date('2026-12-19T10:00:00Z'),
  });
  return { svc, sos, pos, changed, setSo: (s: typeof soState) => { soState = s; }, finish: () => { completed = true; } };
}
const line = (variantId: string, quantity: number) => ({ variantId, group: 'MATERIAL' as const, quantity, discountPercent: 0, freeQuantity: 0, note: null });

describe('the project BOQ', () => {
  it('shows Available, Partial and None from free stock, and what still has to be bought', async () => {
    const { svc } = world({ stocks: [stock('a', { free: 10, onHand: 10 }), stock('b', { free: 3, onHand: 3 }), stock('c', { free: 0, incoming: 4 })] });
    await svc.save(admin, 'p1', { lines: [line('a', 5), line('b', 8), line('c', 10)] });
    const v = await svc.get(admin, 'p1');
    expect(v.lines.map((l) => [l.status, l.shortfall])).toEqual([['AVAILABLE', 0], ['PARTIAL', 5], ['NONE', 6]]);
    expect(v.canEdit).toBe(true);
  });

  it('is editable by members, not by outsiders, and not once the to-do is done', async () => {
    const w = world({ stocks: [stock('a')] });
    await w.svc.save(member, 'p1', { lines: [line('a', 1)] });
    await expect(w.svc.save(outsider, 'p1', { lines: [line('a', 1)] })).rejects.toThrow();
    const done = world({ stocks: [stock('a')], completed: true });
    await expect(done.svc.save(admin, 'p1', { lines: [line('a', 1)] })).rejects.toThrow(/Reopen/);
    expect((await done.svc.get(admin, 'p1')).locked).toBe(true);
  });

  it('refuses a product that is archived or missing, and a project with no BOQ step', async () => {
    const w = world({ stocks: [stock('a', { archived: true })] });
    await expect(w.svc.save(admin, 'p1', { lines: [line('a', 1)] })).rejects.toThrow(/catalog/);
    await expect(w.svc.save(admin, 'p1', { lines: [line('zz', 1)] })).rejects.toThrow(/catalog/);
    const none = world({ stocks: [stock('a')], hasTodo: false });
    await expect(none.svc.save(admin, 'p1', { lines: [line('a', 1)] })).rejects.toThrow(/no BOQ step/);
  });

  it('counts its lines for the to-do rule', async () => {
    const w = world({ stocks: [stock('a')] });
    expect(await w.svc.lineCount('p1')).toBe(0);
    await w.svc.save(admin, 'p1', { lines: [line('a', 1)] });
    expect(await w.svc.lineCount('p1')).toBe(1);
  });
});

describe('making the orders', () => {
  const stocks = [
    stock('a', { free: 10, onHand: 10, vendorId: 'v1' }),
    stock('b', { free: 2, onHand: 2, vendorId: 'v1' }),
    stock('c', { free: 0, vendorId: 'v2', costPrice: 40 }),
    stock('d', { free: 0, vendorId: null }),
  ];

  it('one sales quotation for everything, one purchase quotation per vendor for the shortage only', async () => {
    const w = world({ stocks: stocks.slice(0, 3) });
    await w.svc.save(admin, 'p1', { lines: [line('a', 5), line('b', 7), line('c', 3)] });
    const v = await w.svc.createOrders(admin, 'p1');
    expect(w.sos).toHaveLength(1);
    expect((w.sos[0] as { lines: unknown[] }).lines).toHaveLength(3);
    expect(w.pos.map((p) => [p.vendorId, p.lines.map((l) => [l.variantId, l.quantity])])).toEqual([
      ['v1', [['b', 5]]],
      ['v2', [['c', 3]]],
    ]);
    expect(v.orders?.salesOrder?.number).toBe('SO-1');
    expect(v.orders?.purchaseOrders).toHaveLength(2);
  });

  it('is refused for a short product with no vendor, for people outside Office, and a second time', async () => {
    const w = world({ stocks });
    await w.svc.save(admin, 'p1', { lines: [line('d', 2)] });
    await expect(w.svc.createOrders(admin, 'p1')).rejects.toThrow(/vendor/);
    expect(w.sos).toHaveLength(0);

    const x = world({ stocks: stocks.slice(0, 1) });
    await x.svc.save(admin, 'p1', { lines: [line('a', 1)] });
    await expect(x.svc.createOrders(member, 'p1')).rejects.toThrow(/Only the Admin/);
    await x.svc.createOrders(admin, 'p1');
    expect(x.pos).toHaveLength(0);
    await expect(x.svc.createOrders(admin, 'p1')).rejects.toThrow(/already made/);
  });
});

describe('"Material ready" from the BOQ', () => {
  it('has nothing to judge by with no lines, and waits for the BOQ to be marked done', async () => {
    const w = world({ stocks: [stock('a', { free: 10 })] });
    expect(await w.svc.materialReady('p1')).toBeNull();
    await w.svc.save(admin, 'p1', { lines: [line('a', 5)] });
    expect(await w.svc.materialReady('p1')).toBe(false);
  });

  it('with no order yet: ready when every line is in free stock', async () => {
    const ok = world({ stocks: [stock('a', { free: 10 }), stock('b', { free: 5 })] });
    await ok.svc.save(admin, 'p1', { lines: [line('a', 5), line('b', 5)] });
    ok.finish();
    expect(await ok.svc.materialReady('p1')).toBe(true);
    const short = world({ stocks: [stock('a', { free: 10 }), stock('b', { free: 2 })] });
    await short.svc.save(admin, 'p1', { lines: [line('a', 5), line('b', 5)] });
    short.finish();
    expect(await short.svc.materialReady('p1')).toBe(false);
  });

  it('with orders made: ready when the delivery is reserved, not while it waits or is only a quotation', async () => {
    const w = world({ stocks: [stock('a', { free: 0, vendorId: 'v1' })] });
    await w.svc.save(admin, 'p1', { lines: [line('a', 5)] });
    await w.svc.createOrders(admin, 'p1');
    w.finish();
    w.setSo({ status: 'QUOTATION', deliveries: [] });
    expect(await w.svc.materialReady('p1')).toBe(false);
    w.setSo({ status: 'CONFIRMED', deliveries: [{ status: 'READY', availability: 'WAITING' }] });
    expect(await w.svc.materialReady('p1')).toBe(false);
    w.setSo({ status: 'CONFIRMED', deliveries: [{ status: 'READY', availability: 'READY' }] });
    expect(await w.svc.materialReady('p1')).toBe(true);
    w.setSo({ status: 'DELIVERED', deliveries: [{ status: 'DONE', availability: 'READY' }] });
    expect(await w.svc.materialReady('p1')).toBe(true);
  });

  it('tells the projects that use a product to look again', async () => {
    const w = world({ stocks: [stock('a')] });
    await w.svc.save(admin, 'p1', { lines: [line('a', 1)] });
    await w.svc.onStockMoved(['a']);
    await w.svc.onStockMoved(['zzz']);
    expect(w.changed).toEqual(['p1']);
  });
});

describe('cut lengths in the BOQ', () => {
  const bar = stock('bar20', { barLength: 20, free: 1, onHand: 1 });
  const cutLine = (quantity: number, cutLength?: number) => ({ ...line('bar20', quantity), ...(cutLength ? { cutLength } : {}) });

  it('picks the size that fits and buys only the bars that are short', async () => {
    const w = world({ stocks: [bar], plan: { bars: 3, fromPieces: 1 } });
    await w.svc.save(admin, 'p1', { lines: [{ ...line('bar10', 7), cutLength: 12 }] });
    const v = await w.svc.createOrders(admin, 'p1');
    expect(v.lines[0]).toMatchObject({ variantId: 'bar20', cutLength: 12, bars: 3, fromPieces: 1, shortfall: 2 });
    expect((w.sos[0] as { lines: object[] }).lines).toMatchObject([{ variantId: 'bar20', cutLength: 12, quantity: 7, unitPrice: 100 }]);
    expect(w.pos[0]!.lines).toMatchObject([{ variantId: 'bar20', quantity: 2 }]);
  });

  it('keeps the length when a screen saves without it', async () => {
    const w = world({ stocks: [bar] });
    await w.svc.save(admin, 'p1', { lines: [cutLine(2, 12)] });
    await w.svc.save(admin, 'p1', { lines: [cutLine(3)] });
    expect((await w.svc.get(admin, 'p1')).lines[0]).toMatchObject({ cutLength: 12, quantity: 3 });
  });

  it('refuses a length no size reaches', async () => {
    const w = world({ stocks: [bar] });
    await expect(w.svc.save(admin, 'p1', { lines: [cutLine(1, 25)] })).rejects.toThrow('No size');
  });
});
