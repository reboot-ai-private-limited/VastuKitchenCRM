import { describe, expect, it } from 'vitest';
import { DEFAULT_TODO_MASTER, type TodoMasterDto } from '@vastu/contracts';
import { TodoPlan } from '../services/todoPlan.js';
import { NOW, admin, designer, tech, today, world } from '../testing/fakes.js';
import { MeasurementsUseCase } from './measurements.usecases.js';
import { CompleteTodoUseCase, ReopenTodoUseCase } from './todos.usecases.js';

const measurer = { id: 'measure1', role: 'MEASUREMENT' as const };
const measureLead = { id: 'measure2', role: 'MEASUREMENT' as const, isLead: true };

const MASTER: TodoMasterDto = {
  autoCreate: true,
  items: DEFAULT_TODO_MASTER.items.filter((i) => ['MEASUREMENT', 'DESIGN_APPROVED'].includes(i.key)),
};

async function setup(master: TodoMasterDto = MASTER) {
  const w = world();
  w.projects.members.push('measure1', 'measure2');
  const plan = new TodoPlan(
    { get: async () => master, save: async () => {} },
    w.todos,
    w.lists,
    w.projects,
    w.directory,
    w.alerts,
    today,
    () => NOW,
  );
  const complete = new CompleteTodoUseCase(
    w.access,
    w.todos,
    w.projects,
    w.directory,
    w.alerts,
    w.views,
    () => NOW,
    plan,
  );
  const reopen = new ReopenTodoUseCase(w.access, w.todos, w.projects, w.views, plan);
  const audit: string[] = [];
  const uc = new MeasurementsUseCase({
    access: w.access,
    todos: w.todos,
    projects: w.projects,
    directory: w.directory,
    storage: w.storage,
    alerts: w.alerts,
    views: w.views,
    plan,
    complete,
    reopen,
    audit: { record: async (e) => void audit.push(e.action) },
    leadMeasurements: async () => [
      { id: 'le1', note: '10 x 8 ft', userId: 'measure1', at: NOW, files: [] },
    ],
  });
  await plan.onProjectCreated('proj1', 'admin1');
  const step = () => w.todos.rows.find((t) => t.system?.key === 'MEASUREMENT')!;
  const design = () => w.todos.rows.find((t) => t.system?.key === 'DESIGN_APPROVED')!;
  const add = (title: string) => uc.add(measurer, step().id, { title, note: 'sizes', files: [] });
  return { ...w, plan, uc, complete, reopen, audit, step, design, add };
}

describe('measurements', () => {
  it('a new project measures first, and the design waits', async () => {
    const s = await setup({ ...MASTER, autoCreate: false });
    expect(s.todos.rows.map((t) => t.system?.key)).toEqual(['MEASUREMENT', 'DESIGN_APPROVED']);
    expect(s.design().system?.openedAt).toBeNull();
    await expect(s.complete.execute(admin, s.step().id)).rejects.toThrow(/Final/);
  });

  it('the final one completes the step; there is only ever one', async () => {
    const s = await setup();
    await s.add('Wall A');
    await s.add('Wall B');
    const [a, b] = s.step().measurements!;
    await s.uc.setFinal(measureLead, s.step().id, a!.id, true);
    expect(s.step().completedAt).not.toBeNull();
    expect(s.design().system?.openedAt).toEqual(NOW);

    await s.uc.setFinal(measureLead, s.step().id, b!.id, true);
    expect(s.step().measurements!.map((m) => m.final)).toEqual([false, true]);
    expect(s.step().completedAt).not.toBeNull();

    await s.uc.setFinal(measureLead, s.step().id, b!.id, false);
    expect(s.step().completedAt).toBeNull();
    expect(s.design().system?.openedAt).toBeNull();
    expect(s.audit).toEqual([
      'measurement.added',
      'measurement.added',
      'measurement.final',
      'measurement.final',
      'measurement.unfinal',
    ]);
  });

  it('who may add and who may mark final', async () => {
    const s = await setup();
    await expect(
      s.uc.add(tech, s.step().id, { title: 'x', note: 'y', files: [] }),
    ).rejects.toThrow(/Measurement team/);
    await s.add('Wall A');
    const id = s.step().measurements![0]!.id;
    // The project's measurement team is assigned by default; without that, only the lead or Admin.
    expect(s.step().assigneeIds).toEqual(['measure1', 'measure2']);
    await s.todos.update(s.step().id, { assigneeIds: [] });
    await expect(s.uc.setFinal(measurer, s.step().id, id, true)).rejects.toThrow(/Measurement lead/);
    await expect(s.uc.setFinal(designer, s.step().id, id, true)).rejects.toThrow(/Measurement lead/);
    await s.todos.update(s.step().id, { assigneeIds: ['measure1'] });
    await s.uc.setFinal(measurer, s.step().id, id, true);
    await expect(s.uc.remove(admin, s.step().id, id)).rejects.toThrow(/Switch Final off/);
  });

  it('copies a measurement from the lead once', async () => {
    const s = await setup();
    expect(await s.uc.fromLead(measurer, s.step().id)).toHaveLength(1);
    const body = { title: 'From lead', leadEntryId: 'le1', files: [] };
    await s.uc.add(measurer, s.step().id, body);
    expect(s.step().measurements![0]).toMatchObject({ note: '10 x 8 ft', leadEntryId: 'le1' });
    await expect(s.uc.add(measurer, s.step().id, body)).rejects.toThrow(/already/);
  });

  it('reopening by hand takes the final mark off', async () => {
    const s = await setup();
    await s.add('Wall A');
    await s.uc.setFinal(admin, s.step().id, s.step().measurements![0]!.id, true);
    await s.reopen.execute(admin, s.step().id);
    expect(s.step().measurements![0]!.final).toBe(false);
  });

  it('adds the step to an older project, locking a design nobody has started', async () => {
    const without = {
      ...MASTER,
      items: MASTER.items.filter((i) => !i.measurement).map((i) => ({ ...i, waitsFor: [] })),
    };
    const s = await setup(without);
    expect(s.design().system?.openedAt).toEqual(NOW);
    const later = new TodoPlan(
      { get: async () => MASTER, save: async () => {} },
      s.todos,
      s.lists,
      s.projects,
      s.directory,
      s.alerts,
      today,
      () => NOW,
    );
    expect(await later.addMeasurementStep('proj1', 'admin1')).toBe(true);
    expect(s.design().system).toMatchObject({ waitsFor: ['MEASUREMENT'], openedAt: null });
    expect(await later.addMeasurementStep('proj1', 'admin1')).toBe(false);
  });
});

describe('Dispatch and the gate pass', () => {
  const master: TodoMasterDto = {
    autoCreate: true,
    items: DEFAULT_TODO_MASTER.items
      .filter((i) => i.key === 'DISPATCH')
      .map((i) => ({ ...i, waitsFor: [] })),
  };

  it('cannot be ticked by hand until something has gone out, and the pass finishes it', async () => {
    const s = await setup(master);
    const dispatch = () => s.todos.rows.find((t) => t.system?.key === 'DISPATCH')!;
    const guarded = new CompleteTodoUseCase(
      s.access,
      s.todos,
      s.projects,
      s.directory,
      s.alerts,
      s.views,
      () => NOW,
      s.plan,
      undefined,
      async () => false,
    );
    await expect(guarded.execute(admin, dispatch().id)).rejects.toThrow(/Gone out/);
    expect(await s.plan.goodsGoneOut('proj1', 'admin1')).toBe(true);
    expect(dispatch().completedAt).not.toBeNull();
    expect(await s.plan.goodsGoneOut('proj1', 'admin1')).toBe(false);
  });
});
