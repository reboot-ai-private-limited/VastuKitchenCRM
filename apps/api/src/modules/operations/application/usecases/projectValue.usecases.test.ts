import { describe, expect, it } from 'vitest';
import type { ValueEntry } from '../../domain/valueEntry.port.js';
import type { OpsContext } from './ops.usecases.js';
import { ProjectValueUseCase } from './projectValue.usecases.js';

function setup() {
  const rows: ValueEntry[] = [];
  const project = { id: 'p1', value: null as number | null, memberIds: [], designerId: null };
  const context = {
    projects: {
      basics: async () => ({ ...project }),
      setValue: async (_id: string, value: number) => {
        project.value = value;
      },
    },
    ops: { findByProject: async () => ({ charges: [{ amount: 5000 }], payments: [{ amount: 100000 }] }) },
    today: () => '2026-12-09',
    now: () => new Date(),
  } as unknown as OpsContext;
  const uc = new ProjectValueUseCase(
    context,
    {
      add: async (e) => {
        rows.push({ ...e, id: String(rows.length + 1) });
      },
      list: async () => rows,
    },
    { find: async () => [{ id: 'a1', name: 'Arjit' }] },
  );
  return { uc, project };
}

const admin = { id: 'a1', role: 'ADMIN' as const };

describe('project value history', () => {
  it('adds amounts up, with extras, receipts and what is due', async () => {
    const { uc, project } = setup();
    await uc.add(admin, 'p1', { amount: 200000, on: '2026-12-07' });
    const view = await uc.add(admin, 'p1', { amount: 40000 });
    expect(project.value).toBe(240000);
    expect(view).toMatchObject({ startingValue: 0, total: 245000, received: 100000, due: 145000 });
    expect(view.entries.map((e) => [e.amount, e.on, e.byName])).toEqual([
      [200000, '2026-12-07', 'Arjit'],
      [40000, '2026-12-09', 'Arjit'],
    ]);
  });

  it('needs a note to go down, and never goes below zero', async () => {
    const { uc } = setup();
    await uc.add(admin, 'p1', { amount: 1000 });
    await expect(uc.add(admin, 'p1', { amount: -100 })).rejects.toThrow(/why/);
    await expect(uc.add(admin, 'p1', { amount: -5000, note: 'oops' })).rejects.toThrow(/zero/);
  });

  it('is only changed by people who handle payments', async () => {
    const { uc } = setup();
    await expect(
      uc.add({ id: 'd1', role: 'DESIGNER' }, 'p1', { amount: 1 }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
