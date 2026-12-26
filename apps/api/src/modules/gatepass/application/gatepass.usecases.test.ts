import { describe, expect, it } from 'vitest';
import type { GatePass, GatePassRepositoryPort, NewGatePass } from '../domain/gatepass.js';
import { GatePassService } from './gatepass.usecases.js';

const admin = { id: 'admin1', role: 'ADMIN' as const };
const gm = { id: 'gm1', role: 'FACTORY' as const, isLead: true };
const worker = { id: 'w1', role: 'FACTORY' as const, isLead: false };

function memoryRepo(): GatePassRepositoryPort {
  const rows: GatePass[] = [];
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
    version: async () => version,
    claim: async (_p, v) => (v === version ? (version++, true) : false),
  };
}

function setup() {
  const world = { boq: [{ variantId: 'v1', label: 'P1', unit: 'pcs', quantity: 5 }] as { variantId: string; cutLength?: number; label: string; unit: string; quantity: number }[], released: true, lock: true, audit: [] as string[], asked: [] as boolean[] };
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
    boq: async () => world.boq,
    dispatch: async () => ({
      id: 't1',
      title: 'Dispatch',
      completed: false,
      released: world.released,
    }),
    dispatchReady: async (includeLocked) => (world.asked.push(includeLocked), []),
    requireRelease: async () => world.lock,
    activity: async () => {},
    audit: { record: async (e) => void world.audit.push(e.action) },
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

  it('with the lock on, nothing is made or let out before Dispatch is released', async () => {
    const s = setup();
    s.world.released = false;
    await expect(s.make(1)).rejects.toThrow(/not released/);
    s.world.released = true;
    const pass = await s.make(1);
    s.world.released = false;
    await expect(s.service.goneOut(gm, pass.id)).rejects.toThrow(/not released/);
    await s.service.ready(gm);
    expect(s.world.asked).toEqual([false]);
  });

  it('with the lock off, a pass can be made and let out at any time', async () => {
    const s = setup();
    s.world.lock = false;
    s.world.released = false;
    const pass = await s.make(1);
    await expect(s.service.goneOut(gm, pass.id)).resolves.toMatchObject({ status: 'GONE_OUT' });
    await s.service.ready(gm);
    expect(s.world.asked).toEqual([true]);
  });

  it('keeps two cut sizes of one product apart', async () => {
    const s = setup();
    const cutTo = (length: number) => ({ length, width: null, height: null, unit: 'mm' as const });
    s.world.boq = [8, 12].map((cutLength) => ({ variantId: 'v1', cutTo: cutTo(cutLength), label: `cut ${cutLength}`, unit: 'pieces', quantity: cutLength === 8 ? 2 : 3 }));
    const body = (items: { variantId: string; cutTo?: ReturnType<typeof cutTo>; quantity: number }[]) =>
      s.service.create(gm, 'proj1', { items, carrierName: 'Raju' });
    await body([{ variantId: 'v1', cutTo: cutTo(8), quantity: 2 }, { variantId: 'v1', cutTo: cutTo(12), quantity: 1 }]);
    const view = await s.service.forProject(gm, 'proj1');
    expect(view.lines.map((l) => l.left)).toEqual([0, 2]);
    // Without a size there is no telling which is meant.
    await expect(body([{ variantId: 'v1', quantity: 1 }])).rejects.toThrow(/not on/);
  });

  it('part loads add up and never exceed the BOQ; a pass goes out once', async () => {
    const s = setup();
    const first = await s.make(2);
    await expect(s.make(4)).rejects.toThrow(/only 3 of 5/);
    await s.service.goneOut(gm, first.id);
    await expect(s.service.goneOut(gm, first.id)).rejects.toThrow(/already gone out/);
    await s.service.goneOut(gm, (await s.make(3)).id);
    const gate = await s.service.forProject(gm, 'proj1');
    expect(gate.lines[0]).toMatchObject({ sent: 5, left: 0 });
    expect(s.world.audit).toEqual([
      'gate_pass.made',
      'gate_pass.gone_out',
      'gate_pass.made',
      'gate_pass.gone_out',
    ]);
  });

  it('a cancelled pass frees its quantity and cannot go out', async () => {
    const s = setup();
    const pass = await s.make(5);
    await s.service.cancel(gm, pass.id, 'wrong vehicle');
    await expect(s.service.goneOut(gm, pass.id)).rejects.toThrow(/cancelled/);
    await expect(s.make(5)).resolves.toMatchObject({ status: 'ISSUED' });
  });
});
