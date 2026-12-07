import { describe, expect, it } from 'vitest';
import { DEFAULT_TODO_MASTER, todoMasterSchema, type TodoMasterDto } from '@vastu/contracts';
import { TodoPlan } from '../services/todoPlan.js';
import { NOW, admin, designer, office, today, world } from '../testing/fakes.js';
import { AddMasterTodosUseCase, OverrideTodoUseCase } from './plan.usecases.js';
import {
  CompleteTodoUseCase,
  DeleteTodoUseCase,
  ListTodosUseCase,
  ReopenTodoUseCase,
  UpdateTodoUseCase,
} from './todos.usecases.js';

const base = DEFAULT_TODO_MASTER.items[0]!;
const MASTER: TodoMasterDto = {
  autoCreate: false,
  items: [
    { ...base, key: 'A', title: 'First', waitsFor: [], dueDays: 2 },
    { ...base, key: 'B', title: 'Second', waitsFor: ['A'], dueFrom: 'START', dueDays: 4 },
    { ...base, key: 'P', title: 'Payment', waitsFor: ['A'], team: 'OFFICE', money: true },
  ],
};

async function setup(autoCreate = false) {
  const w = world();
  const master = { get: async () => ({ ...MASTER, autoCreate }), save: async () => {} };
  const plan = new TodoPlan(
    master,
    w.todos,
    w.lists,
    w.projects,
    w.directory,
    w.alerts,
    today,
    () => NOW,
  );
  const byTitle = (title: string) => w.todos.rows.find((t) => t.title === title)!;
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
  return {
    ...w,
    plan,
    byTitle,
    complete,
    add: new AddMasterTodosUseCase(w.access, plan),
    reopen: new ReopenTodoUseCase(w.access, w.todos, w.projects, w.views, plan),
    override: new OverrideTodoUseCase(w.access, w.todos, w.projects, plan, w.views),
  };
}

describe('master to-dos', () => {
  it('the built-in master list is valid, and a loop is refused', () => {
    expect(todoMasterSchema.safeParse(DEFAULT_TODO_MASTER).success).toBe(true);
    const loop = {
      autoCreate: false,
      items: [
        { ...base, key: 'A', waitsFor: ['B'] },
        { ...base, key: 'B', waitsFor: ['A'] },
      ],
    };
    expect(todoMasterSchema.safeParse(loop).success).toBe(false);
  });

  it('adds once, opens what waits for nothing, and staffs it from the department', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    await s.add.execute(admin, 'proj1');
    expect(s.todos.rows).toHaveLength(3);
    expect(s.byTitle('First')).toMatchObject({ dueOn: '2026-11-12', assigneeIds: ['designer1'] });
    expect(s.byTitle('Second')).toMatchObject({ dueOn: '2026-11-14', assigneeIds: [] });
    expect(s.byTitle('Second').system?.openedAt).toBeNull();
  });

  it('does nothing on a new project while switched off', async () => {
    const off = await setup();
    await off.plan.onProjectCreated('proj1', 'admin1');
    expect(off.todos.rows).toHaveLength(0);
    const on = await setup(true);
    await on.plan.onProjectCreated('proj1', 'admin1');
    expect(on.todos.rows).toHaveLength(3);
  });

  it('cannot be completed while waiting, and opens when the earlier one is done', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    await expect(s.complete.execute(admin, s.byTitle('Second').id)).rejects.toThrow(/waiting/);
    await s.complete.execute(designer, s.byTitle('First').id);
    expect(s.byTitle('Second').system?.openedAt).toEqual(NOW);
    expect(s.byTitle('Payment').assigneeIds).toEqual(['office1']);
  });

  it('re-locks untouched work on reopen, and flags work already done', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    await s.complete.execute(admin, s.byTitle('First').id);
    await s.complete.execute(admin, s.byTitle('Second').id);
    await s.reopen.execute(admin, s.byTitle('First').id);
    expect(s.byTitle('Second').system?.checkAgain).toBe(true);
    expect(s.byTitle('Second').completedAt).not.toBeNull();
    expect(s.byTitle('Payment').system?.openedAt).toBeNull();
  });

  it('cannot be deleted; only an Admin can skip it or start it early', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    const del = new DeleteTodoUseCase(s.access, s.todos);
    await expect(del.execute(admin, s.byTitle('First').id)).rejects.toThrow(/locked/);
    await expect(s.override.start(designer, s.byTitle('Second').id, 'rush')).rejects.toThrow();
    await s.override.start(admin, s.byTitle('Second').id, 'rush job');
    expect(s.byTitle('Second').system?.overrideReason).toBe('rush job');
    await s.override.skip(admin, s.byTitle('First').id, 'not for this job');
    expect(s.byTitle('Payment').system?.openedAt).not.toBeNull();
  });

  it('keeps payment to-dos from people who may not see money, including the chat', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    await s.complete.execute(admin, s.byTitle('First').id);
    const list = new ListTodosUseCase(s.access, s.todos, s.views, s.plan);
    const seen = await list.execute(designer, 'proj1', { status: 'all' });
    expect(seen.map((v) => v.todo.title)).not.toContain('Payment');
    expect(JSON.stringify(s.projects.activities)).not.toContain('Payment');
    await expect(s.complete.execute(office, s.byTitle('Payment').id)).rejects.toThrow(/not found/);
  });

  it('needs a reason to move a date, and never moves later dates itself', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    const update = new UpdateTodoUseCase(
      s.access,
      s.todos,
      s.lists,
      s.projects,
      s.directory,
      s.storage,
      s.alerts,
      s.views,
    );
    const id = s.byTitle('First').id;
    await expect(update.execute(admin, id, { dueOn: '2026-11-20' })).rejects.toThrow(/why/);
    await update.execute(admin, id, { dueOn: '2026-11-20', dueReason: 'site not ready' });
    expect(s.byTitle('Second').dueOn).toBe('2026-11-14');
    expect(s.sender.sent.some((m) => m.alert.title === 'Date at risk: Second')).toBe(true);
  });
});

describe('real-world conditions', () => {
  const keyed = (key: string, title: string) => ({ ...base, key, title, waitsFor: [] });

  async function real() {
    const w = world();
    const state = { inProduction: false, driven: true, payments: 0, openRequirements: 1 };
    const production = { state: async () => state, mirror: async () => {} };
    const items = [
      keyed('DESIGN_APPROVED', 'Design'),
      keyed('PAYMENT', 'Payment'),
      keyed('HANDOVER', 'Handover'),
    ];
    const plan = new TodoPlan(
      { get: async () => ({ autoCreate: false, items }), save: async () => {} },
      w.todos,
      w.lists,
      w.projects,
      w.directory,
      w.alerts,
      today,
      () => NOW,
      production,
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
    const byTitle = (title: string) => w.todos.rows.find((t) => t.title === title)!;
    const run = (title: string) => complete.execute(admin, byTitle(title).id);
    return { ...w, state, plan, byTitle, run };
  }

  it('ticks the design to-do from the Design tab, not by hand', async () => {
    const s = await real();
    await s.plan.addTo('proj1', 'admin1');
    await expect(s.run('Design')).rejects.toThrow(/Design tab/);
    s.projects.designStage = 'APPROVED';
    await s.plan.sync('proj1');
    expect(s.byTitle('Design').completedAt).not.toBeNull();
  });

  it('needs a recorded payment, and no open requirements before handover closes', async () => {
    const s = await real();
    await s.plan.addTo('proj1', 'admin1');
    await expect(s.run('Payment')).rejects.toThrow(/Record the payment/);
    await expect(s.run('Handover')).rejects.toThrow(/requirement/);
    expect(s.projects.closed).toEqual([]);
    s.state.payments = 1;
    s.state.openRequirements = 0;
    await s.run('Payment');
    await s.run('Handover');
    expect(s.projects.closed).toEqual(['proj1']);
  });

  it('will not take over a project already running in Production', async () => {
    const s = await real();
    s.state.inProduction = true;
    await expect(s.plan.addTo('proj1', 'admin1')).rejects.toThrow(/already running/);
    expect(s.todos.rows).toHaveLength(0);
  });
});
