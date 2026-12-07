import type { MasterTodoDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { addDays } from '@/shared/time/businessDate.js';
import { downstreamOf, hasWork, isLocked, pendingFor } from '../../domain/plan.rules.js';
import type {
  ActorRef,
  BusinessToday,
  ProductionPort,
  ProjectBasics,
  ProjectsGatewayPort,
  TodoListRepositoryPort,
  TodoMasterRepositoryPort,
  TodoRepositoryPort,
  UserDirectoryPort,
} from '../../domain/ports.js';
import type { SystemTodo, Todo } from '../../domain/todo.entity.js';
import type { TodoAlerts } from './todoAlerts.js';

export const PLAN_LIST_NAME = 'Project plan';
const DESIGN_KEY = 'DESIGN_APPROVED';

const systemOf = (m: MasterTodoDto): SystemTodo => ({
  key: m.key,
  team: m.team,
  waitsFor: [...m.waitsFor],
  dueFrom: m.dueFrom,
  dueDays: m.dueDays,
  assign: m.assign,
  personId: m.personId,
  needsFile: m.needsFile,
  highImpact: m.highImpact,
  money: m.money,
  openedAt: null,
  overrideReason: null,
  skippedReason: null,
  checkAgain: false,
});

/** Gives projects their locked to-dos and opens or re-locks them as the work moves. */
export class TodoPlan {
  constructor(
    private readonly master: TodoMasterRepositoryPort,
    private readonly todos: TodoRepositoryPort,
    private readonly lists: TodoListRepositoryPort,
    private readonly projects: ProjectsGatewayPort,
    private readonly directory: UserDirectoryPort,
    private readonly alerts: TodoAlerts,
    private readonly today: BusinessToday,
    private readonly now: () => Date = () => new Date(),
    private readonly production?: ProductionPort,
  ) {}

  private all(projectId: string): Promise<Todo[]> {
    return this.todos.list({ projectId, status: 'all' });
  }

  /** Adds the master to-dos a project does not have yet. Safe to repeat. */
  async addTo(projectId: string, byId: string): Promise<void> {
    const project = await this.projects.basics(projectId);
    if (!project || project.stage === 'CLOSED') return;
    const { items } = await this.master.get();
    const have = new Set((await this.all(projectId)).map((t) => t.system?.key));
    const missing = items.filter((i) => !have.has(i.key));
    if (missing.length === 0) return;
    if ((await this.production?.state(projectId))?.inProduction)
      throw AppError.conflict(
        'This project is already running in Production. Master to-dos cannot take it over yet.',
      );

    const list =
      (await this.lists.listByProject(projectId, true)).find((l) => l.name === PLAN_LIST_NAME) ??
      (await this.lists.create({ projectId, name: PLAN_LIST_NAME, createdById: byId }));
    const start = this.today(this.now());
    for (const item of missing) {
      await this.todos.create({
        projectId,
        listId: list.id,
        title: item.title,
        notes: null,
        images: [],
        assigneeIds: [],
        notifyOnDoneIds: [],
        dueOn:
          item.dueFrom === 'START' && item.dueDays !== null ? addDays(start, item.dueDays) : null,
        createdById: byId,
        system: systemOf(item),
      });
    }
    await this.sync(projectId);
  }

  /** The "new project" hook: only when the Admin switched it on. */
  async onProjectCreated(projectId: string, byId: string): Promise<void> {
    if ((await this.master.get()).autoCreate) await this.addTo(projectId, byId);
  }

  /** Opens every to-do that has nothing left to wait for, and staffs open ones that have nobody. */
  async sync(projectId: string): Promise<void> {
    const project = await this.projects.basics(projectId);
    if (!project) return;
    let all = await this.all(projectId);
    if (!all.some((t) => t.system)) return;
    if (project.stage !== 'CLOSED' && project.designStage === 'APPROVED') {
      const design = all.find((t) => t.system?.key === DESIGN_KEY && !t.completedAt);
      if (design) {
        await this.todos.complete(design.id, design.createdById, this.now());
        all = await this.all(projectId);
      }
    }
    // Before opening anything: clearing payment is what lets Dispatch onto the project.
    await this.mirror(projectId, all);
    if (project.stage === 'CLOSED') return;
    // Mirroring may have just added people to the project.
    const team = (await this.projects.basics(projectId)) ?? project;
    for (const todo of all) {
      const system = todo.system;
      if (!system || todo.completedAt) continue;
      const waiting = pendingFor(todo, all).length > 0;
      if (isLocked(todo)) {
        if (!waiting) await this.open(todo, team);
      } else if (system.checkAgain && !waiting) {
        await this.todos.update(todo.id, { system: { ...system, checkAgain: false } });
      } else if (system.assign === 'TEAM' && todo.assigneeIds.length === 0) {
        // The department was put on the project after this opened.
        const { assigneeIds, tell } = await this.people(system, team);
        if (assigneeIds.length > 0) {
          await this.todos.update(todo.id, { assigneeIds });
          await this.alerts.opened(todo, tell, team.name);
        }
      }
    }
  }

  private async mirror(projectId: string, all: Todo[]): Promise<void> {
    const locked = all.filter((t) => t.system);
    await this.production?.mirror(
      projectId,
      locked[0]!.createdById,
      locked.map((t) => ({
        key: t.system!.key,
        done: t.completedAt !== null,
        dueOn: t.dueOn,
      })),
    );
  }

  /** The real-world conditions a locked to-do has before it may be ticked. */
  async beforeComplete(actor: ActorRef, todo: Todo): Promise<void> {
    const key = todo.system?.key;
    if (!key || !this.production) return;
    if (key === DESIGN_KEY) {
      const project = await this.projects.basics(todo.projectId);
      if (project?.designStage !== 'APPROVED')
        throw AppError.conflict('Approve the design on the Design tab; this then ticks itself.');
      return;
    }
    if (key !== 'PAYMENT' && key !== 'HANDOVER') return;
    const state = await this.production.state(todo.projectId);
    if (!state.driven) throw AppError.conflict('The design has to be approved first.');
    if (key === 'PAYMENT' && state.payments === 0)
      throw AppError.conflict(
        'Record the payment on the Production tab first. An Admin can use "Not needed" with a reason.',
      );
    if (key === 'HANDOVER') {
      if (state.openRequirements > 0)
        throw AppError.conflict('Resolve every additional requirement before handover.');
      // Close first: if the Final Delivery post is missing, nothing changes.
      await this.projects.close(actor, todo.projectId);
    }
  }

  async open(todo: Todo, project: ProjectBasics, overrideReason?: string): Promise<void> {
    const system = todo.system!;
    const { assigneeIds, tell } = await this.people(system, project);
    const updated = await this.todos.update(todo.id, {
      system: {
        ...system,
        openedAt: this.now(),
        overrideReason: overrideReason ?? system.overrideReason,
      },
      assigneeIds: todo.assigneeIds.length > 0 ? todo.assigneeIds : assigneeIds,
      dueOn:
        todo.dueOn ??
        (system.dueFrom === 'OPEN' && system.dueDays !== null
          ? addDays(this.today(this.now()), system.dueDays)
          : null),
    });
    if (!updated) return;
    // Payment to-dos never reach the project chat: not everyone there may know about money.
    if (!system.money) {
      await this.projects.recordActivity(updated.projectId, {
        type: 'TODO_OPENED',
        actorId: null,
        data: this.line(updated),
      });
    }
    // Nobody on it: the Admins have to hand it out, or it sits unnoticed.
    const recipients = updated.assigneeIds.length > 0 ? tell : await this.directory.adminIds();
    await this.alerts.opened(updated, recipients, project.name);
  }

  /**
   * A finished to-do was reopened: later ones that nobody has touched lock again; the rest stay
   * and are marked "check again".
   */
  async reopened(todo: Todo): Promise<void> {
    if (!todo.system) return;
    for (const later of downstreamOf(todo.system.key, await this.all(todo.projectId))) {
      const system = later.system!;
      if (isLocked(later) || system.overrideReason) continue;
      if (hasWork(later)) {
        await this.todos.update(later.id, { system: { ...system, checkAgain: true } });
      } else {
        await this.todos.update(later.id, {
          system: { ...system, openedAt: null },
          assigneeIds: [],
          ...(system.dueFrom === 'OPEN' ? { dueOn: null } : {}),
        });
      }
    }
  }

  /** What a chat line needs to know about a locked to-do. */
  line(todo: Todo): Record<string, unknown> {
    return {
      todoId: todo.id,
      todoTitle: todo.title,
      team: todo.system?.team,
      highImpact: todo.system?.highImpact ?? false,
    };
  }

  private async people(
    system: SystemTodo,
    project: ProjectBasics,
  ): Promise<{ assigneeIds: string[]; tell: string[] }> {
    if (system.assign === 'NONE') return { assigneeIds: [], tell: [] };
    const ids = system.assign === 'PERSON' ? [system.personId!] : project.memberIds;
    const users = (await this.directory.find(ids)).filter(
      (u) => u.active && (system.assign === 'PERSON' || u.role === system.team),
    );
    const assigneeIds = users.map((u) => u.id);
    const leads = assigneeIds.filter((id) => project.leadIds.includes(id));
    return { assigneeIds, tell: leads.length > 0 ? leads : assigneeIds };
  }
}
