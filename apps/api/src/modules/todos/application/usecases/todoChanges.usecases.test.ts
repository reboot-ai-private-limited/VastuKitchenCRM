import { describe, expect, it } from 'vitest';
import { DEFAULT_TODO_MASTER, type TodoMasterDto } from '@vastu/contracts';
import { TodoPlan } from '../services/todoPlan.js';
import { NOW, admin, designer, office, tech, today, world } from '../testing/fakes.js';
import {
  CompleteTodoUseCase,
  CreateTodoUseCase,
  GetTodoHistoryUseCase,
  ListTodoCandidatesUseCase,
  UpdateTodoUseCase,
} from './todos.usecases.js';
import { CreateTodoListUseCase } from './lists.usecases.js';

const base = DEFAULT_TODO_MASTER.items.find((i) => i.key === 'DESIGN_APPROVED')!;
const FILE = `vastu-test/projects/proj1/todos/`;

function setup(items: TodoMasterDto['items'] = []) {
  const w = world();
  const mirror: Array<() => void> = [];
  const plan = new TodoPlan(
    { get: async () => ({ autoCreate: false, items }), save: async () => {} },
    w.todos,
    w.lists,
    w.projects,
    w.directory,
    w.alerts,
    today,
    () => NOW,
    {
      state: async () => ({
        inProduction: false,
        driven: true,
        paid: 0,
        orderValue: null,
        openRequirements: 0,
      }),
      snapshot: async () => ({ items: [] }),
      setCharge: async () => true,
      takeOver: async () => {},
      // Clearing payment happens while mirroring: tests queue what it does.
      mirror: async () => {
        mirror.splice(0).forEach((f) => f());
      },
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
  return {
    w,
    plan,
    mirror,
    complete,
    createList: new CreateTodoListUseCase(w.access, w.lists),
    create: new CreateTodoUseCase(
      w.access,
      w.todos,
      w.projects,
      w.directory,
      w.storage,
      w.alerts,
      w.views,
      plan,
    ),
    update: new UpdateTodoUseCase(
      w.access,
      w.todos,
      w.lists,
      w.projects,
      w.directory,
      w.storage,
      w.alerts,
      w.views,
      plan,
      complete,
    ),
    history: new GetTodoHistoryUseCase(w.access, w.projects),
    byTitle: (title: string) => w.todos.rows.find((t) => t.title === title)!,
  };
}

const empty = { notifyOnDoneIds: [], images: [] };

describe('people waiting for payment clearance', () => {
  it('may be assigned; their alerts wait until they join, then come as one', async () => {
    const s = setup([{ ...base, key: 'A', title: 'First', waitsFor: [], assign: 'NONE' }]);
    s.w.projects.pending = ['dispatch1'];
    await s.plan.addTo('proj1', 'admin1');
    const { list } = await s.createList.execute(admin, 'proj1', { name: 'Site' });
    await s.create.execute(admin, list.id, {
      ...empty,
      title: 'Load the truck',
      assigneeIds: ['dispatch1', 'tech1'],
    });
    // Tarun is told now; Rakesh is not on the project yet.
    const assigned = s.w.sender.sent.filter((m) => m.alert.title.includes('Load the truck'));
    expect(assigned.flatMap((m) => m.userIds)).toEqual(['tech1']);

    // Payment clears: Rakesh joins and hears about his to-do once.
    s.mirror.push(() => {
      s.w.projects.members = [...s.w.projects.members, 'dispatch1'];
      s.w.projects.pending = [];
    });
    await s.plan.sync('proj1');
    const welcome = s.w.sender.sent.filter((m) => m.userIds.includes('dispatch1'));
    expect(welcome).toHaveLength(1);
    expect(welcome[0]!.alert.title).toBe('Assigned to you: Load the truck');
  });

  it('are still refused when not on the project at all', async () => {
    const s = setup();
    const { list } = await s.createList.execute(admin, 'proj1', { name: 'Site' });
    await expect(
      s.create.execute(admin, list.id, { ...empty, title: 'X', assigneeIds: ['dispatch1'] }),
    ).rejects.toThrow(/on this project/);
  });
});

describe('"needs a file" to-dos', () => {
  async function fileTodo() {
    const s = setup([
      { ...base, key: 'F', title: 'Cut list', waitsFor: [], needsFile: true, team: 'DESIGNER' },
    ]);
    await s.plan.addTo('proj1', 'admin1');
    return { ...s, id: s.byTitle('Cut list').id };
  }
  const file = (n: number) => ({
    publicId: `${FILE}f${n}.pdf`,
    fileName: `cut-${n}.pdf`,
    resourceType: 'raw' as const,
  });

  it('stay open after an upload, even from an older app that asks for "mark done"; a tap finishes them', async () => {
    const s = await fileTodo();
    await s.update.execute(designer, s.id, { files: [file(1)] });
    expect(s.byTitle('Cut list').completedAt).toBeNull();
    await s.update.execute(designer, s.id, { files: [file(1), file(2)], markDone: true });
    expect(s.byTitle('Cut list').completedAt).toBeNull();
    expect(s.byTitle('Cut list').files).toHaveLength(2);
    await s.complete.execute(designer, s.id);
    expect(s.byTitle('Cut list').completedAt).not.toBeNull();
  });

  it('cannot be ticked with no file', async () => {
    const s = await fileTodo();
    await expect(s.complete.execute(designer, s.id)).rejects.toThrow(/Attach the file/);
  });

  it('put a files line, with the new files only, in the chat and the history', async () => {
    const s = await fileTodo();
    await s.update.execute(designer, s.id, { files: [file(1)] });
    await s.update.execute(designer, s.id, { files: [file(1), file(2), file(3)] });
    const lines = s.w.projects.activities.filter((a) => a.type === 'TODO_FILES_ADDED');
    expect(lines.map((l) => l.data['count'])).toEqual([1, 2]);
    expect(lines[1]!.data['files']).toEqual([
      { publicId: file(2).publicId, fileName: 'cut-2.pdf', resourceType: 'raw' },
      { publicId: file(3).publicId, fileName: 'cut-3.pdf', resourceType: 'raw' },
    ]);
    expect(lines.every((l) => !l.hidden)).toBe(true);
  });
});

describe("a to-do's history", () => {
  it('lists its own changes in order, payment lines included, for those who may see it', async () => {
    const s = setup([
      { ...base, key: 'P', title: 'Advance', waitsFor: [], team: 'OFFICE', money: true },
    ]);
    await s.plan.addTo('proj1', 'admin1');
    const { list } = await s.createList.execute(admin, 'proj1', { name: 'Site' });
    const own = await s.create.execute(admin, list.id, {
      ...empty,
      title: 'Measure again',
      assigneeIds: [],
    });
    await s.update.execute(admin, own.todo.id, { assigneeIds: ['tech1'] });
    await s.update.execute(admin, own.todo.id, { dueOn: '2026-11-20' });
    await s.complete.execute(admin, own.todo.id);

    const lines = await s.history.execute(admin, own.todo.id);
    expect(lines.map((l) => l.type)).toEqual([
      'TODO_CREATED',
      'TODO_ASSIGNED',
      'TODO_DUE_CHANGED',
      'TODO_COMPLETED',
    ]);

    // The payment to-do's lines are hidden from the chat but kept for its own history.
    const pay = s.byTitle('Advance');
    await s.update.execute(admin, pay.id, { dueOn: '2026-11-25', dueReason: 'customer asked' });
    const payLines = await s.history.execute(admin, pay.id);
    expect(payLines.map((l) => l.type)).toContain('TODO_DUE_CHANGED');
    expect(
      s.w.projects.activities.filter((a) => a.data['todoId'] === pay.id).every((a) => a.hidden),
    ).toBe(true);
    // Someone who may not see money cannot open its history.
    await expect(s.history.execute(designer, pay.id)).rejects.toThrow(/not found/);
  });
});

describe('handing a to-do to someone who is not on the project', () => {
  async function extra() {
    const s = setup();
    const { list } = await s.createList.execute(admin, 'proj1', { name: 'Site' });
    await s.create.execute(admin, list.id, {
      ...empty,
      title: 'Shelf',
      assigneeIds: [],
      siteRequirement: true,
      team: 'TECHNICIAN',
    });
    const candidates = new ListTodoCandidatesUseCase(s.w.access, s.w.projects, s.w.directory);
    return { ...s, id: s.byTitle('Shelf').id, candidates };
  }

  it("lets the Admin, the department head and the project's lead add from that department", async () => {
    for (const actor of ['admin', 'head', 'lead'] as const) {
      const s = await extra();
      if (actor === 'lead') s.w.projects.leadIds = ['tech1'];
      const who = actor === 'admin' ? admin : actor === 'head' ? { ...tech, isLead: true } : tech;
      expect((await s.candidates.execute(who, s.id)).map((c) => c.id)).toEqual(['tech2']);
      await s.update.execute(who, s.id, { assigneeIds: ['tech1', 'tech2'] });
      expect(s.w.projects.members).toContain('tech2');
    }
  });

  it('refuses anyone else, and anyone from another department', async () => {
    const s = await extra();
    expect(await s.candidates.execute(tech, s.id)).toEqual([]);
    await expect(s.update.execute(tech, s.id, { assigneeIds: ['tech2'] })).rejects.toThrow(
      /on this project/,
    );
    await expect(
      s.update.execute({ ...office, isLead: true }, s.id, { assigneeIds: ['tech2'] }),
    ).rejects.toThrow(/on this project/);
    await expect(s.update.execute(admin, s.id, { assigneeIds: ['designer2'] })).rejects.toThrow(
      /on this project/,
    );
    expect(s.w.projects.members).not.toContain('tech2');
  });

  it('still saves when someone already on it has since left', async () => {
    const s = await extra();
    s.w.directory.users.find((u) => u.id === 'tech1')!.active = false;
    await s.update.execute(admin, s.id, { title: 'Shelves', assigneeIds: ['tech1'] });
    expect(s.byTitle('Shelves').assigneeIds).toEqual(['tech1']);
  });
});
