import { TodoViewBuilder } from '../services/todoViews.js';
import { UpdateTodoListUseCase } from './lists.usecases.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TODO_MASTER, todoMasterSchema, type TodoMasterDto } from '@vastu/contracts';
import { TodoPlan } from '../services/todoPlan.js';
import { NOW, admin, designer, office, tech, today, world } from '../testing/fakes.js';
import { AddMasterTodosUseCase, OverrideTodoUseCase } from './plan.usecases.js';
import {
  CompleteTodoUseCase,
  DeleteTodoUseCase,
  ListTodosUseCase,
  ReopenTodoUseCase,
  UpdateTodoUseCase,
} from './todos.usecases.js';

const base = DEFAULT_TODO_MASTER.items.find((i) => i.key === 'DESIGN_APPROVED')!;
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

  it('links prerequisite work without exposing the payment task', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    const second = s.byTitle('Second');
    const views = new TodoViewBuilder(
      s.directory,
      s.storage,
      today,
      () => NOW,
      async () => s.todos.rows,
    );
    const [view] = await views.build(
      [{ ...second, system: { ...second.system!, waitsFor: ['A', 'P'] } }],
      { id: designer.id, isAdmin: false },
    );
    expect(view?.system?.prerequisiteIds).toEqual([s.byTitle('First').id]);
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

  it('cannot be deleted; only an Admin or its team lead can skip it or start it early', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    const del = new DeleteTodoUseCase(s.access, s.todos);
    await expect(del.execute(admin, s.byTitle('First').id)).rejects.toThrow(/locked/);
    await expect(s.override.start(designer, s.byTitle('Second').id, 'rush')).rejects.toThrow(
      /team lead/,
    );
    await s.override.start(admin, s.byTitle('Second').id, 'rush job');
    expect(s.byTitle('Second').system?.overrideReason).toBe('rush job');
    // The team lead of the to-do's department (Design here) may too; another team's lead may not.
    const lead = { ...designer, isLead: true };
    const techLead = { ...tech, isLead: true };
    s.projects.members.push('designer1');
    await expect(
      s.override.skip(techLead, s.byTitle('Second').id, 'not for this job'),
    ).rejects.toThrow(/team lead/);
    const seen = await s.override.skip(lead, s.byTitle('Second').id, 'not for this job');
    expect(seen.system?.skippedReason).toBe('not for this job');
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
    // Its lines exist for the to-do's own history, but none of them reaches the project chat.
    expect(JSON.stringify(s.projects.activities.filter((a) => !a.hidden))).not.toContain('Payment');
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
    const state = {
      inProduction: false,
      driven: true,
      paid: 0,
      orderValue: 1000 as number | null,
      openRequirements: 1,
    };
    const snapshot = {
      items: [{ key: 'PAYMENT', done: true, dueOn: null, files: [] }],
    };
    const production = {
      state: async () => state,
      mirror: async () => {},
      snapshot: async () => snapshot,
      setCharge: async () => true,
      takeOver: async () => {
        state.inProduction = false;
      },
    };
    const shared: unknown[] = [];
    const items = [
      keyed('DESIGN_APPROVED', 'Design'),
      { ...keyed('PAYMENT', 'Payment'), money: true, paymentPercent: 50 },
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
      async (change) => {
        shared.push(change);
      },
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
    return { ...w, state, plan, byTitle, run, shared, complete };
  }

  it('ticking "Design approved" approves the design, for the people allowed to', async () => {
    const s = await real();
    await s.plan.addTo('proj1', 'admin1');
    const design = s.byTitle('Design').id;
    // A technician on the project may not approve the design.
    await expect(s.complete.execute(tech, design)).rejects.toThrow(/Design team lead/);
    expect(s.projects.designStage).toBe('NOT_STARTED');
    // A designer on the project's Design team may.
    const view = await s.complete.execute(designer, design);
    expect(s.projects.designStage).toBe('APPROVED');
    expect(s.projects.approvals).toEqual(['designer1']);
    expect(view.todo.completedById).toBe('designer1');
    expect(view.system?.approvesDesign).toBe(true);
    expect(s.projects.types()).toContain('TODO_COMPLETED');
  });

  it('still ticks itself when the design is approved elsewhere', async () => {
    const s = await real();
    await s.plan.addTo('proj1', 'admin1');
    s.projects.designStage = 'APPROVED';
    await s.plan.sync('proj1');
    expect(s.byTitle('Design').completedAt).not.toBeNull();
    expect(s.projects.activities.find((a) => a.type === 'TODO_COMPLETED')?.data['auto']).toBe(
      'DESIGN',
    );
  });

  it('needs a recorded payment, and no open requirements before handover closes', async () => {
    const s = await real();
    await s.plan.addTo('proj1', 'admin1');
    await expect(s.run('Payment')).rejects.toThrow(/Not enough/);
    await expect(s.run('Handover')).rejects.toThrow(/requirement/);
    expect(s.projects.closed).toEqual([]);
    s.state.paid = 500;
    s.state.openRequirements = 0;
    await s.plan.sync('proj1');
    // Money in does not finish the to-do: someone marks it done.
    expect(s.byTitle('Payment').completedAt).toBeNull();
    await s.run('Payment');
    expect(s.byTitle('Payment').completedAt).not.toBeNull();
    await s.run('Handover');
    expect(s.projects.closed).toEqual(['proj1']);
  });

  it('will not take over a project already running in Production', async () => {
    const s = await real();
    s.state.inProduction = true;
    await expect(s.plan.addTo('proj1', 'admin1')).rejects.toThrow(/already running/);
    expect(s.todos.rows).toHaveLength(0);
  });

  it('puts a payment file in a restricted Docs folder', async () => {
    const s = await real();
    await s.plan.addTo('proj1', 'admin1');
    await s.plan.announceFiles(
      {
        ...s.byTitle('Payment'),
        files: [{ publicId: 'p1', fileName: 'r.pdf', resourceType: 'raw' }],
      },
      'admin1',
    );
    expect(s.shared.at(-1)).toMatchObject({ tag: 'PRODUCTION', restricted: true, add: true });
  });

  it('reopens a payment when its receipt is removed', async () => {
    const s = await real();
    await s.plan.addTo('proj1', 'admin1');
    s.state.paid = 600;
    await s.run('Payment');
    expect(s.byTitle('Payment').completedAt).not.toBeNull();
    s.state.paid = 0;
    await s.plan.sync('proj1');
    expect(s.byTitle('Payment').completedAt).toBeNull();
  });

  it('moves a hand-run project across, keeping what was finished', async () => {
    const s = await real();
    s.state.inProduction = true;
    s.projects.designStage = 'APPROVED';
    await s.plan.adopt('proj1', 'admin1');
    expect(s.byTitle('Design').completedAt).not.toBeNull();
    expect(s.byTitle('Payment').completedAt).not.toBeNull();
    expect(s.byTitle('Handover').completedAt).toBeNull();
  });
});

describe('closed projects and a design that is not needed', () => {
  it('changes nothing on a closed project', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    s.projects.stage = 'CLOSED';
    await expect(s.complete.execute(admin, s.byTitle('First').id)).rejects.toThrow(/closed/);
    await expect(s.override.skip(admin, s.byTitle('First').id, 'late')).rejects.toThrow(/closed/);
    expect(s.byTitle('First').completedAt).toBeNull();
  });

  it('"Not needed" on the design to-do settles the design, and bringing it back unsettles it', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    const first = s.byTitle('First');
    await s.todos.update(first.id, { system: { ...first.system!, key: 'DESIGN_APPROVED' } });
    await s.override.skip(admin, first.id, 'customer has a drawing');
    expect(s.projects.designStage).toBe('NOT_NEEDED');
    await s.reopen.execute(admin, first.id);
    expect(s.projects.designStage).toBe('NOT_STARTED');
  });
});

describe('to-do statuses', () => {
  it('a new project gets the design to-do even with auto-add off, and its steps move design', async () => {
    const w = world();
    const plan = new TodoPlan(
      // Without the measurement step, so the design is open straight away.
      {
        get: async () => ({
          ...DEFAULT_TODO_MASTER,
          items: DEFAULT_TODO_MASTER.items
            .filter((i) => !i.measurement)
            .map((i) => ({ ...i, waitsFor: i.waitsFor.filter((k) => k !== 'MEASUREMENT') })),
        }),
        save: async () => {},
      },
      w.todos,
      w.lists,
      w.projects,
      w.directory,
      w.alerts,
      today,
      () => NOW,
    );
    await plan.onProjectCreated('proj1', 'admin1');
    expect(w.todos.rows.map((t) => t.system?.key)).toEqual(['DESIGN_APPROVED']);

    const override = new OverrideTodoUseCase(w.access, w.todos, w.projects, plan, w.views);
    const id = w.todos.rows[0]!.id;
    const view = await override.setStatus(designer, id, 'Shared with customer');
    expect(view.system).toMatchObject({ status: 'Shared with customer' });
    expect(w.projects.designStage).toBe('SHARED');
    expect(w.projects.activities.at(-1)).toMatchObject({ type: 'TODO_STATUS' });
    await expect(override.setStatus(designer, id, 'Approved')).rejects.toThrow(/Mark done/);
    await expect(override.setStatus(designer, id, 'Nope')).rejects.toThrow(/no such status/);
  });
});

describe('production to-dos stay', () => {
  it('cannot be deleted, even by an Admin, and their list cannot be archived', async () => {
    const s = await setup();
    await s.add.execute(admin, 'proj1');
    const del = new DeleteTodoUseCase(s.access, s.todos, s.plan);
    await expect(del.execute(admin, s.byTitle('First').id)).rejects.toThrow(/locked/);
    const lists = new UpdateTodoListUseCase(s.access, s.lists, s.todos);
    await expect(
      lists.execute(admin, s.byTitle('First').listId, { archived: true }),
    ).rejects.toThrow(/cannot be changed/);
  });
});

describe('who a to-do goes to', () => {
  const step = (team: 'TECHNICIAN' | 'DISPATCH', assign: 'TEAM' | 'LEAD') => ({
    ...base,
    key: 'S',
    title: 'Step',
    waitsFor: [],
    team,
    assign,
  });
  async function run(item: TodoMasterDto['items'][number], arrange: (w: ReturnType<typeof world>) => void) {
    const w = world();
    arrange(w);
    const plan = new TodoPlan(
      { get: async () => ({ autoCreate: true, items: [item] }), save: async () => {} },
      w.todos,
      w.lists,
      w.projects,
      w.directory,
      w.alerts,
      today,
      () => NOW,
    );
    await plan.addTo('proj1', 'admin1');
    return { ...w, todo: w.todos.rows[0]! };
  }
  const head = (w: ReturnType<typeof world>, id: string) => {
    w.directory.users.find((u) => u.id === id)!.isLead = true;
  };

  it("gives it to the project's lead only", async () => {
    const s = await run(step('TECHNICIAN', 'LEAD'), (w) => {
      w.projects.members.push('tech2');
      w.projects.leadIds = ['tech2'];
    });
    expect(s.todo.assigneeIds).toEqual(['tech2']);
  });

  it('brings in the department head when the department is not on the project', async () => {
    for (const assign of ['TEAM', 'LEAD'] as const) {
      const s = await run(step('TECHNICIAN', assign), (w) => {
        w.projects.members = ['designer1'];
        head(w, 'tech2');
      });
      expect(s.todo.assigneeIds).toEqual(['tech2']);
      expect(s.projects.members).toContain('tech2');
    }
  });

  it('leaves it for the Admins when there is no head', async () => {
    const s = await run(step('TECHNICIAN', 'LEAD'), (w) => {
      w.projects.members = ['designer1'];
    });
    expect(s.todo.assigneeIds).toEqual([]);
    expect(s.sender.ofType('TODO_ASSIGNED')[0]!.userIds).toEqual(['admin1']);
  });

  it('keeps an inactive lead and tells the Admins to reassign', async () => {
    const s = await run(step('TECHNICIAN', 'LEAD'), (w) => {
      w.projects.leadIds = ['tech1'];
      w.directory.users.find((u) => u.id === 'tech1')!.active = false;
    });
    expect(s.todo.assigneeIds).toEqual(['tech1']);
    const told = s.sender.sent.find((a) => a.alert.title === 'Reassign: Step')!;
    expect(told.userIds).toEqual(['admin1']);
  });

  it('holds the alert of a head who waits for payment', async () => {
    const s = await run(step('DISPATCH', 'LEAD'), (w) => {
      head(w, 'dispatch1');
      w.projects.queueJoins = ['dispatch1'];
    });
    expect(s.todo.assigneeIds).toEqual(['dispatch1']);
    expect(s.projects.pending).toEqual(['dispatch1']);
    expect(s.sender.sent).toEqual([]);
  });
});
