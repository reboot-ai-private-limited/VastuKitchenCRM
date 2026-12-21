import { describe, expect, it } from 'vitest';
import type { GatePass, GatePassRepositoryPort, NewGatePass } from '../domain/gatepass.js';
import { GatePassService, type GatePassDeps } from './gatepass.usecases.js';

const admin = { id: 'admin1', role: 'ADMIN' as const };
const gm = { id: 'gm1', role: 'FACTORY' as const, isLead: true };
const worker = { id: 'w1', role: 'FACTORY' as const, isLead: false };

function memoryRepo(): GatePassRepositoryPort {
  const rows: GatePass[] = [];
  const skip = new Set<string>();
  let version = 0;
  const change = (id: string, patch: Partial<GatePass>) => {
    const p = rows.find((r) => r.id === id && r.status === 'ISSUED');
    if (!p) return null;
    Object.assign(p, patch);
    return { ...p };
  };
  return {
    async create(n: NewGatePass) {
      const p: GatePass = {
        ...n,
        id: `p${rows.length + 1}`,
        number: `GP-2026-000${rows.length + 1}`,
        status: 'ISSUED',
        goneOutById: null,
        goneOutAt: null,
        cancelledById: null,
        cancelledAt: null,
        cancelReason: null,
        notDeducted: [],
      };
      rows.push(p);
      return { ...p };
    },
    findById: async (id) => rows.find((r) => r.id === id) ?? null,
    ofProject: async () => rows.map((r) => ({ ...r })),
    list: async () => rows,
    markGoneOut: async (id, byId, at) =>
      change(id, { status: 'GONE_OUT', goneOutById: byId, goneOutAt: at }),
    cancel: async (id, byId, at, reason) =>
      change(id, {
        status: 'CANCELLED',
        cancelledById: byId,
        cancelledAt: at,
        cancelReason: reason,
      }),
    setNotDeducted: async (id, notDeducted) =>
      void Object.assign(
        rows.find((r) => r.id === id)!,
        { notDeducted },
      ),
    project: async () => ({ notSending: [...skip], version }),
    claim: async (_p, v) => (v === version ? (version++, true) : false),
    setNotSending: async (_p, id, on) => void (on ? skip.add(id) : skip.delete(id)),
  };
}

function setup(over: Partial<GatePassDeps> = {}) {
  const world = { released: true, done: false, audit: [] as string[], shipped: [] as unknown[] };
  const service = new GatePassService({
    repo: memoryRepo(),
    project: async () => ({
      name: 'Rao kitchen',
      customerId: 'c1',
      siteAddress: 'Siliguri',
      closed: false,
    }),
    projectNames: async () => [],
    names: async (ids) => new Map(ids.map((i) => [i, i])),
    boq: async () => ({
      salesOrderId: 'so1',
      lines: [
        { variantId: 'v1', label: 'P1', unit: 'pcs', quantity: 5 },
        { variantId: 'v2', label: 'Glue', unit: 'kg', quantity: 2 },
      ],
    }),
    dispatch: async () => ({
      id: 't1',
      title: 'Dispatch',
      completed: world.done,
      released: world.released,
    }),
    dispatchReady: async () => [],
    goodsGoneOut: async () => (world.done = true),
    ship: async (_a, _so, wanted) => {
      world.shipped.push(wanted);
      return { deliveries: ['DLV-1'], short: [] };
    },
    activity: async () => {},
    audit: { record: async (e) => void world.audit.push(e.action) },
    ...over,
  });
  const make = (quantity: number) =>
    service.create(gm, 'proj1', { items: [{ variantId: 'v1', quantity }], carrierName: 'Raju' });
  return { service, world, make };
}

describe('gate pass', () => {
  it('is for the Factory lead and Admin, not the rest of Factory', async () => {
    const s = setup();
    await expect(s.service.list(worker, undefined)).rejects.toThrow(/team lead/);
    await expect(s.service.list(gm, undefined)).resolves.toEqual([]);
    await expect(s.service.list(admin, undefined)).resolves.toEqual([]);
  });

  it('cannot be made or let out before Dispatch is released', async () => {
    const s = setup();
    s.world.released = false;
    await expect(s.make(1)).rejects.toThrow(/not released/);
    s.world.released = true;
    const pass = await s.make(1);
    s.world.released = false;
    await expect(s.service.goneOut(gm, pass.id, undefined)).rejects.toThrow(/not released/);
  });

  it('part loads add up, never exceed the BOQ, and the last one finishes Dispatch', async () => {
    const s = setup();
    const first = await s.make(2);
    await expect(s.make(4)).rejects.toThrow(/only 3 of 5/);
    await s.service.goneOut(gm, first.id, undefined);
    await expect(s.service.goneOut(gm, first.id, undefined)).rejects.toThrow(/already gone out/);
    let gate = await s.service.forProject(gm, 'proj1');
    expect(gate.lines[0]).toMatchObject({ sent: 2, left: 3 });

    // Glue is used up in the factory.
    await s.service.setNotSending(gm, 'proj1', 'v2', true);
    expect(s.world.done).toBe(false);
    const rest = await s.make(3);
    await s.service.goneOut(gm, rest.id, undefined);
    gate = await s.service.forProject(gm, 'proj1');
    expect(gate.lines[0]).toMatchObject({ sent: 5, left: 0 });
    expect(s.world.done).toBe(true);
    expect(s.world.shipped).toEqual([
      [{ variantId: 'v1', quantity: 2 }],
      [{ variantId: 'v1', quantity: 3 }],
    ]);
    expect(s.world.audit).toEqual([
      'gate_pass.made',
      'gate_pass.gone_out',
      'gate_pass.not_sending',
      'gate_pass.made',
      'gate_pass.gone_out',
      'gate_pass.dispatch_done',
    ]);
  });

  it('a cancelled pass frees its quantity and cannot go out', async () => {
    const s = setup();
    const pass = await s.make(5);
    await s.service.cancel(gm, pass.id, 'wrong vehicle');
    await expect(s.service.goneOut(gm, pass.id, undefined)).rejects.toThrow(/cancelled/);
    await expect(s.make(5)).resolves.toMatchObject({ status: 'ISSUED' });
    expect(await s.service.hasGoneOut('proj1')).toBe(false);
  });

  it('with the stock setting off nothing is reported; a stock failure never stops the goods', async () => {
    const off = setup({ ship: async () => null });
    const a = await off.make(1);
    expect((await off.service.goneOut(gm, a.id, undefined)).notDeducted).toEqual([]);

    const broken = setup({
      ship: async () => {
        throw new Error('no stock');
      },
    });
    const b = await broken.make(1);
    const out = await broken.service.goneOut(gm, b.id, undefined);
    expect(out).toMatchObject({ status: 'GONE_OUT', notDeducted: [{ label: 'P1', quantity: 1 }] });
  });

  it('with no BOQ, Dispatch finishes only when told that was everything', async () => {
    const s = setup({ boq: async () => ({ salesOrderId: null, lines: [] }) });
    const box = () =>
      s.service.create(gm, 'proj1', {
        items: [{ label: 'Box', quantity: 4 }],
        carrierName: 'Raju',
      });
    await s.service.goneOut(gm, (await box()).id, false);
    expect(s.world.done).toBe(false);
    await s.service.goneOut(gm, (await box()).id, true);
    expect(s.world.done).toBe(true);
  });
});
