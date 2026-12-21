import {
  DEFAULT_PROJECT_TYPE_ID,
  type CreateProjectTypeBodyDto,
  type ProjectTypeDto,
  type TodoMasterDto,
  type UpdateProjectTypeBodyDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { isLocked, mayOverride, mayChangeStatus, DESIGN_KEY } from '../../domain/plan.rules.js';
import { statusesFor } from '@vastu/contracts';
import type {
  ActorRef,
  ProjectsGatewayPort,
  ProjectTypeRepositoryPort,
  TodoMasterRepositoryPort,
  TodoRepositoryPort,
} from '../../domain/ports.js';
import type { TodoAccessService } from '../services/todoAccess.js';
import type { TodoPlan } from '../services/todoPlan.js';
import type { TodoView, TodoViewBuilder } from '../services/todoViews.js';

function assertAdmin(actor: ActorRef): void {
  if (actor.role !== 'ADMIN') throw AppError.forbidden('Only an Admin can do that.');
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);

export class TodoMasterUseCase {
  constructor(private readonly master: TodoMasterRepositoryPort & ProjectTypeRepositoryPort) {}

  async get(actor: ActorRef, typeId: string = DEFAULT_PROJECT_TYPE_ID): Promise<TodoMasterDto> {
    assertAdmin(actor);
    await this.requireType(typeId);
    return this.master.get(typeId);
  }

  async save(actor: ActorRef, typeId: string, input: TodoMasterDto): Promise<TodoMasterDto> {
    assertAdmin(actor);
    await this.requireType(typeId);
    await this.master.save(input, typeId);
    return input;
  }

  /** Any staff member: the lead's "open projects" dialog needs them. The customer never sees these. */
  async listTypes(actor: ActorRef): Promise<ProjectTypeDto[]> {
    if (actor.role === 'CUSTOMER') throw AppError.forbidden();
    return this.master.listTypes();
  }

  async createType(actor: ActorRef, input: CreateProjectTypeBodyDto): Promise<ProjectTypeDto> {
    assertAdmin(actor);
    // A new type starts empty (no to-dos) unless the Admin chose another type's list to copy.
    const from = input.copyFromId;
    if (from) await this.requireType(from);
    const taken = new Set((await this.master.listTypes()).map((t) => t.id));
    const base = slug(input.name) || 'type';
    let id = base;
    for (let n = 2; taken.has(id); n += 1) id = `${base}_${n}`;
    if ((await this.master.listTypes()).some((t) => t.name.toLowerCase() === input.name.toLowerCase())) {
      throw AppError.conflict('A project type with that name already exists.');
    }
    return this.master.createType({
      id,
      name: input.name,
      interestKeys: input.interestKeys,
      master: from ? await this.master.get(from) : { autoCreate: true, items: [] },
    });
  }

  async updateType(actor: ActorRef, typeId: string, patch: UpdateProjectTypeBodyDto): Promise<ProjectTypeDto> {
    assertAdmin(actor);
    await this.requireType(typeId);
    const clean = {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.interestKeys !== undefined ? { interestKeys: patch.interestKeys } : {}),
      ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
    };
    if (clean.archived && typeId === DEFAULT_PROJECT_TYPE_ID) {
      throw AppError.conflict('The original project type cannot be archived.');
    }
    if (clean.name !== undefined) {
      const dup = (await this.master.listTypes()).some(
        (t) => t.id !== typeId && t.name.toLowerCase() === clean.name!.toLowerCase(),
      );
      if (dup) throw AppError.conflict('A project type with that name already exists.');
    }
    const updated = await this.master.updateType(typeId, clean);
    if (!updated) throw AppError.notFound('Project type not found.');
    return updated;
  }

  private async requireType(typeId: string): Promise<void> {
    if (!(await this.master.findType(typeId))) throw AppError.notFound('Project type not found.');
  }
}

/** Gives an existing project the master to-dos it does not have. */
export class AddMasterTodosUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly plan: TodoPlan,
  ) {}

  async execute(actor: ActorRef, projectId: string): Promise<void> {
    assertAdmin(actor);
    const project = await this.access.forProject(projectId, actor);
    if (project.stage === 'CLOSED') throw AppError.conflict('This project is closed.');
    await this.plan.addTo(projectId, actor.id);
  }

  /** "Move to to-dos": a project run by hand in Production, keeping what is finished. */
  async adopt(actor: ActorRef, projectId: string): Promise<void> {
    assertAdmin(actor);
    const project = await this.access.forProject(projectId, actor);
    if (project.stage === 'CLOSED') throw AppError.conflict('This project is closed.');
    await this.plan.adopt(projectId, actor.id);
  }
}

/**
 * "Start anyway" and "Not needed": the way past a lock for the Admin or the team lead of the
 * to-do's department, always with a reason.
 */
export class OverrideTodoUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly todos: TodoRepositoryPort,
    private readonly projects: ProjectsGatewayPort,
    private readonly plan: TodoPlan,
    private readonly views: TodoViewBuilder,
    private readonly now: () => Date = () => new Date(),
    private readonly canClear: (actor: ActorRef) => boolean = (actor) => actor.role === 'ADMIN',
  ) {}

  async start(actor: ActorRef, todoId: string, reason: string): Promise<TodoView> {
    const todo = await this.load(actor, todoId);
    if (!isLocked(todo)) throw AppError.conflict('This to-do is not waiting for anything.');
    const project = await this.projects.basics(todo.projectId);
    if (!project) throw AppError.notFound('Project not found.');
    await this.plan.open(todo, project, reason);
    await this.record(actor, todoId, 'TODO_OVERRIDDEN', reason);
    return this.view(actor, todoId);
  }

  async skip(actor: ActorRef, todoId: string, reason: string): Promise<TodoView> {
    const todo = await this.load(actor, todoId);
    if (todo.completedAt) throw AppError.conflict('This to-do is already done.');
    if (todo.system!.key === 'HANDOVER')
      throw AppError.conflict('Handover closes the project, so it cannot be skipped.');
    await this.todos.update(todoId, { system: { ...todo.system!, skippedReason: reason } });
    await this.todos.complete(todoId, actor.id, this.now());
    await this.record(actor, todoId, 'TODO_SKIPPED', reason);
    await this.plan.sync(todo.projectId);
    return this.view(actor, todoId);
  }

  /** Moves a to-do to one of its steps. The last step is "done" and is ticked as usual. */
  async setStatus(actor: ActorRef, todoId: string, status: string): Promise<TodoView> {
    const { todo, isAdmin } = await this.access.loadTodoForChange(todoId, actor);
    const system = todo.system;
    const statuses = system ? statusesFor(system.key, system.statuses) : [];
    const index = statuses.indexOf(status);
    if (!system || index < 0) throw AppError.badRequest('This to-do has no such status.');
    if (!mayChangeStatus({ ...actor, isAdmin }, todo))
      throw AppError.forbidden('Only the team doing it or an Admin can change this.');
    if (todo.completedAt) throw AppError.conflict('Reopen the to-do to change its status.');
    if (isLocked(todo)) throw AppError.conflict('This to-do is still waiting for earlier work.');
    if (index === statuses.length - 1)
      throw AppError.conflict('Use "Mark done" for the last status.');
    if ((system.status ?? statuses[0]) === status) return this.view(actor, todoId);
    await this.todos.update(todoId, { system: { ...system, status } });
    if (system.key === DESIGN_KEY)
      await this.projects.setDesignProgress(
        todo.projectId,
        index === 0 ? 'NOT_STARTED' : /shared/i.test(status) ? 'SHARED' : 'IN_DESIGN',
      );
    await this.projects.recordActivity(todo.projectId, {
      type: 'TODO_STATUS',
      actorId: actor.id,
      data: { ...this.plan.line(todo), status },
      ...(system.money ? { hidden: true } : {}),
    });
    return this.view(actor, todoId);
  }

  /** Accounts let a payment through with money still due, saying why. */
  async clear(actor: ActorRef, todoId: string, reason: string): Promise<TodoView> {
    const { todo } = await this.access.loadTodoForChange(todoId, actor);
    if (!this.canClear(actor)) throw AppError.forbidden('Only Accounts or an Admin can do that.');
    if (!todo.system?.money) throw AppError.conflict('This is not a payment to-do.');
    if (todo.completedAt) throw AppError.conflict('This to-do is already done.');
    if (isLocked(todo)) throw AppError.conflict('This to-do is still waiting for earlier work.');
    await this.todos.update(todoId, { system: { ...todo.system, clearedReason: reason } });
    await this.todos.complete(todoId, actor.id, this.now());
    // A payment line: kept for the to-do's history, never in the project chat.
    await this.projects.recordActivity(todo.projectId, {
      type: 'TODO_CLEARED',
      actorId: actor.id,
      data: { ...this.plan.line(todo), reason },
      hidden: true,
    });
    await this.plan.sync(todo.projectId);
    return this.view(actor, todoId);
  }

  private async load(actor: ActorRef, todoId: string) {
    const { todo, isAdmin } = await this.access.loadTodoForChange(todoId, actor);
    if (!todo.system) throw AppError.conflict('Only to-dos from the master list can be locked.');
    if (!mayOverride({ ...actor, isAdmin }, todo.system.team))
      throw AppError.forbidden('Only an Admin or the team lead can do that.');
    return todo;
  }

  private async record(
    actor: ActorRef,
    todoId: string,
    type: 'TODO_OVERRIDDEN' | 'TODO_SKIPPED',
    reason: string,
  ): Promise<void> {
    const todo = (await this.todos.findById(todoId))!;
    await this.projects.recordActivity(todo.projectId, {
      type,
      actorId: actor.id,
      data: { ...this.plan.line(todo), reason },
      ...(todo.system?.money ? { hidden: true } : {}),
    });
  }

  private async view(actor: ActorRef, todoId: string): Promise<TodoView> {
    const { todo, isAdmin } = await this.access.loadTodo(todoId, actor);
    return (
      await this.views.build([todo], {
        id: actor.id,
        role: actor.role,
        isLead: actor.isLead,
        isAdmin,
      })
    )[0]!;
  }
}
