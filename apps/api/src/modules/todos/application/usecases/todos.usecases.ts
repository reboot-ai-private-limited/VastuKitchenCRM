import type {
  CreateTodoBodyDto,
  ListTodosQueryDto,
  ProjectActivityDto,
  UpdateTodoBodyDto,
} from '@vastu/contracts';
import { can } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import { isInFolder, projectFolder, projectTodoFilesFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type {
  ActorRef,
  DirectoryUser,
  Membership,
  ProjectsGatewayPort,
  TodoListRepositoryPort,
  TodoRepositoryPort,
  UserDirectoryPort,
} from '../../domain/ports.js';
import { isLocked, mayOverride } from '../../domain/plan.rules.js';
import type { StoredImage, Todo, TodoPatch } from '../../domain/todo.entity.js';
import type { TodoPlan } from '../services/todoPlan.js';
import {
  assertOpen,
  assertPeople,
  mayBringIn,
  teamOf,
  type TodoAccessService,
} from '../services/todoAccess.js';
import type { TodoAlerts } from '../services/todoAlerts.js';
import type { TodoView, TodoViewBuilder } from '../services/todoViews.js';

const names = (users: DirectoryUser[], ids: string[]): string[] =>
  ids.map((id) => users.find((u) => u.id === id)?.name ?? 'Someone');

/**
 * The "files added" line for the project chat and the to-do's history. Only ids are stored (links
 * expire); the timeline makes fresh links when it is read.
 */
function filesAddedLine(
  todo: Todo,
  files: Array<{ publicId: string; fileName: string; resourceType: 'image' | 'raw' }>,
  photos: StoredImage[],
): Record<string, unknown> | null {
  const all = [
    ...photos.map((p, i) => ({
      publicId: p.publicId,
      fileName: `Photo ${i + 1}.jpg`,
      resourceType: 'image',
      photo: true,
    })),
    ...files.map(({ publicId, fileName, resourceType }) => ({ publicId, fileName, resourceType })),
  ];
  if (all.length === 0) return null;
  return {
    todoId: todo.id,
    todoTitle: todo.title,
    count: all.length,
    files: all.slice(0, 30),
  };
}

/** Photos must have been uploaded into THIS project's folder (the same rule as feed posts). */
function checkImages(
  storage: StoragePort,
  projectId: string,
  images: Array<{
    publicId: string;
    width?: number | undefined;
    height?: number | undefined;
    bytes?: number | undefined;
  }>,
): StoredImage[] {
  const folder = projectFolder(storage.rootFolder, projectId);
  images.forEach((image, index) => {
    if (!isInFolder(image.publicId, folder)) {
      throw AppError.badRequest('A photo does not belong to this project.', [
        { path: ['images', index, 'publicId'], message: 'Upload photos through this project' },
      ]);
    }
  });
  const seen = new Set<string>();
  return images
    .filter((i) => !seen.has(i.publicId) && !!seen.add(i.publicId))
    .map((i) => ({
      publicId: i.publicId,
      width: i.width ?? null,
      height: i.height ?? null,
      bytes: i.bytes ?? null,
    }));
}

export class CreateTodoUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly todos: TodoRepositoryPort,
    private readonly projects: ProjectsGatewayPort,
    private readonly directory: UserDirectoryPort,
    private readonly storage: StoragePort,
    private readonly alerts: TodoAlerts,
    private readonly views: TodoViewBuilder,
    private readonly plan?: TodoPlan,
  ) {}

  async execute(actor: ActorRef, listId: string, input: CreateTodoBodyDto): Promise<TodoView> {
    const { list, membership } = await this.access.loadList(listId, actor);
    assertOpen(membership);
    if (list.archived)
      throw AppError.conflict('This list is archived. Unarchive it to add to-dos.');

    const assigneeIds = await assertPeople(
      this.directory,
      membership,
      input.assigneeIds,
      'assigneeIds',
    );
    const notifyOnDoneIds = await assertPeople(
      this.directory,
      membership,
      input.notifyOnDoneIds,
      'notifyOnDoneIds',
    );
    const images = checkImages(this.storage, list.projectId, input.images);
    if (input.charge !== undefined) {
      if (!input.siteRequirement)
        throw AppError.badRequest('Only an extra requirement can be charged.');
      if (!can(actor.role, 'payments', 'EDIT'))
        throw AppError.forbidden('Only people who handle payments can add a charge.');
    }
    // The department's people on this project, when nobody was named.
    if (input.team && assigneeIds.length === 0) {
      const members = await this.directory.find(membership.memberIds);
      assigneeIds.push(
        ...members.filter((u) => u.active && u.role === input.team).map((u) => u.id),
      );
    }

    const todo = await this.todos.create({
      projectId: list.projectId,
      listId,
      title: input.title,
      notes: input.notes ?? null,
      images,
      assigneeIds,
      notifyOnDoneIds,
      dueOn: input.dueOn ?? null,
      createdById: actor.id,
      ...(input.siteRequirement ? { siteRequirement: true } : {}),
      ...(input.team ? { extraTeam: input.team } : {}),
      ...(input.charge !== undefined ? { charge: input.charge } : {}),
    });
    if (input.charge !== undefined) {
      const saved = await this.plan?.charge(todo, input.charge, actor.id);
      if (saved === false) {
        await this.todos.softDelete(todo.id);
        throw AppError.conflict('A charge can be added once the design is approved.');
      }
    }
    if (images.length > 0) await this.plan?.announceFiles(todo, actor.id);

    const people = await this.directory.find([actor.id, ...assigneeIds]);
    const actorName = names(people, [actor.id])[0]!;
    await this.projects.recordActivity(todo.projectId, {
      type: 'TODO_CREATED',
      actorId: actor.id,
      data: {
        todoId: todo.id,
        todoTitle: todo.title,
        listName: list.name,
        assigneeNames: names(people, assigneeIds),
        dueOn: todo.dueOn,
      },
    });
    const photosLine = filesAddedLine(todo, [], images);
    if (photosLine)
      await this.projects.recordActivity(todo.projectId, {
        type: 'TODO_FILES_ADDED',
        actorId: actor.id,
        data: photosLine,
      });
    await this.alerts.assigned(todo, assigneeIds, actorName, membership.name, actor.id);

    return (
      await this.views.build([todo], {
        id: actor.id,
        role: actor.role,
        isLead: actor.isLead,
        isAdmin: this.access.isAdmin(actor),
      })
    )[0]!;
  }
}

export class UpdateTodoUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly todos: TodoRepositoryPort,
    private readonly lists: TodoListRepositoryPort,
    private readonly projects: ProjectsGatewayPort,
    private readonly directory: UserDirectoryPort,
    private readonly storage: StoragePort,
    private readonly alerts: TodoAlerts,
    private readonly views: TodoViewBuilder,
    private readonly plan?: TodoPlan,
    private readonly complete?: CompleteTodoUseCase,
  ) {}

  /** Of the newly chosen people, those this actor may bring onto the project with the to-do. */
  private async joinable(
    actor: ActorRef,
    todo: Todo,
    membership: Membership,
    added: string[],
  ): Promise<string[]> {
    const team = teamOf(todo);
    const outside = added.filter(
      (id) => !membership.memberIds.includes(id) && !membership.pendingMemberIds.includes(id),
    );
    if (!team || outside.length === 0) return [];
    const leadIds = (await this.projects.basics(todo.projectId))?.leadIds ?? [];
    if (!mayBringIn(actor, team, leadIds)) return [];
    const department = new Set((await this.directory.withRole(team)).map((u) => u.id));
    return outside.filter((id) => department.has(id));
  }

  async execute(actor: ActorRef, todoId: string, input: UpdateTodoBodyDto): Promise<TodoView> {
    const { todo: before, membership, isAdmin } = await this.access.loadTodoForChange(todoId, actor);
    // Captured now: a repository may hand back a live object that the update below mutates.
    const previous = { assigneeIds: [...before.assigneeIds], dueOn: before.dueOn };
    const hadFiles = new Set(before.files.map((f) => f.publicId));
    const hadPhotos = new Set(before.images.map((i) => i.publicId));

    const system = before.system;
    if (system) {
      if (
        (input.title !== undefined && input.title !== before.title) ||
        (input.listId !== undefined && input.listId !== before.listId)
      )
        throw AppError.conflict(
          'This to-do is from the master list: it cannot be renamed or moved.',
        );
      if (
        input.dueOn !== undefined &&
        input.dueOn !== previous.dueOn &&
        previous.dueOn !== null &&
        !input.dueReason
      )
        throw AppError.badRequest('Say why the date is moving.', [
          { path: ['dueReason'], message: 'Required to move this date' },
        ]);
    }

    const patch: TodoPatch = {};
    if (input.files !== undefined) {
      const folder = projectTodoFilesFolder(this.storage.rootFolder, before.projectId);
      const kept = new Map(before.files.map((f) => [f.publicId, f]));
      // Only newly added ids are checked: carried-over Production files live elsewhere.
      if (input.files.some((f) => !kept.has(f.publicId) && !isInFolder(f.publicId, folder)))
        throw AppError.badRequest('A file does not belong to this project.');
      patch.files = input.files.map(
        (f) => kept.get(f.publicId) ?? { ...f, addedById: actor.id, addedAt: new Date() },
      );
    }
    if (input.title !== undefined) patch.title = input.title;
    if (input.notes !== undefined) patch.notes = input.notes;
    if (input.images !== undefined)
      patch.images = checkImages(this.storage, before.projectId, input.images);
    if (input.dueOn !== undefined) patch.dueOn = input.dueOn;
    // Only newly chosen people are checked: someone who has since left must not block a save.
    let joining: string[] = [];
    if (input.assigneeIds !== undefined) {
      const chosen = [...new Set(input.assigneeIds)];
      const added = chosen.filter((id) => !previous.assigneeIds.includes(id));
      joining = await this.joinable(actor, before, membership, added);
      await assertPeople(
        this.directory,
        { ...membership, memberIds: [...membership.memberIds, ...joining] },
        added,
        'assigneeIds',
      );
      patch.assigneeIds = chosen;
    }
    if (input.notifyOnDoneIds !== undefined) {
      const chosen = [...new Set(input.notifyOnDoneIds)];
      await assertPeople(
        this.directory,
        membership,
        chosen.filter((id) => !before.notifyOnDoneIds.includes(id)),
        'notifyOnDoneIds',
      );
      patch.notifyOnDoneIds = chosen;
    }
    if (input.listId !== undefined && input.listId !== before.listId) {
      const target = await this.lists.findById(input.listId);
      if (!target || target.projectId !== before.projectId) {
        throw AppError.badRequest('Choose a list in the same project.', [
          { path: ['listId'], message: 'Not a list of this project' },
        ]);
      }
      if (target.archived) throw AppError.conflict('That list is archived.');
      patch.listId = input.listId;
    }

    // Last, once nothing else can refuse the change.
    for (const userId of joining)
      await this.projects.addToTeam(before.projectId, userId, actor.id);

    const updated = await this.todos.update(todoId, patch);
    if (!updated) throw AppError.notFound('To-do not found.');

    const actorName = (await this.directory.find([actor.id]))[0]?.name ?? 'Someone';

    // Payment to-dos never reach the project chat: their lines are kept for the to-do's history only.
    const quiet = system?.money === true;
    const hidden = quiet ? { hidden: true } : {};
    if (patch.assigneeIds !== undefined) {
      const added = patch.assigneeIds.filter((id) => !previous.assigneeIds.includes(id));
      const removed = previous.assigneeIds.filter((id) => !patch.assigneeIds!.includes(id));
      if (added.length > 0 || removed.length > 0) {
        const people = await this.directory.find([...added, ...removed]);
        await this.projects.recordActivity(updated.projectId, {
          type: 'TODO_ASSIGNED',
          actorId: actor.id,
          data: {
            todoId,
            todoTitle: updated.title,
            addedNames: names(people, added),
            removedNames: names(people, removed),
          },
          ...hidden,
        });
        await this.alerts.assigned(updated, added, actorName, membership.name, actor.id);
      }
    }

    if (patch.dueOn !== undefined && patch.dueOn !== previous.dueOn) {
      await this.projects.recordActivity(updated.projectId, {
        type: 'TODO_DUE_CHANGED',
        actorId: actor.id,
        data: {
          todoId,
          todoTitle: updated.title,
          from: previous.dueOn,
          to: updated.dueOn,
          ...(input.dueReason ? { reason: input.dueReason } : {}),
        },
        ...hidden,
      });
      await this.alerts.dueChanged(updated, actorName, actor.id, membership.name);
      if (system && updated.dueOn) await this.warnLaterDates(updated, membership.name);
      if (system) await this.plan?.sync(updated.projectId);
    }

    if (patch.files !== undefined || patch.images !== undefined) {
      await this.plan?.announceFiles(updated, actor.id);
      const line = filesAddedLine(
        updated,
        updated.files.filter((f) => !hadFiles.has(f.publicId)),
        updated.images.filter((i) => !hadPhotos.has(i.publicId)),
      );
      if (line)
        await this.projects.recordActivity(updated.projectId, {
          type: 'TODO_FILES_ADDED',
          actorId: actor.id,
          data: line,
          ...hidden,
        });
    }

    // "Mark done after upload": a "needs a file" to-do is finished once its new files are saved.
    // Without it, more files can follow and someone ticks it later.
    if (
      input.markDone === true &&
      this.complete &&
      updated.system?.needsFile &&
      !updated.completedAt &&
      !isLocked(updated) &&
      updated.files.some((f) => !hadFiles.has(f.publicId))
    )
      return this.complete.execute(actor, todoId);

    return (
      await this.views.build([updated], {
        id: actor.id,
        role: actor.role,
        isLead: actor.isLead,
        isAdmin,
      })
    )[0]!;
  }

  /** Later dates stay as they are; their people are told they are now at risk. */
  private async warnLaterDates(moved: Todo, projectName: string): Promise<void> {
    const all = await this.todos.list({ projectId: moved.projectId, status: 'open' });
    const admins = await this.directory.adminIds();
    for (const t of all) {
      if (!t.system?.waitsFor.includes(moved.system!.key)) continue;
      if (!t.dueOn || t.dueOn > moved.dueOn!) continue;
      // Payment dates go to Admins only; others on it may not see money.
      const people = t.system.money ? admins : [...admins, ...t.assigneeIds];
      await this.alerts.dateAtRisk(t, moved.title, people, projectName);
    }
  }
}

/** Idempotent: completing a completed to-do changes and announces nothing. */
export class CompleteTodoUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly todos: TodoRepositoryPort,
    private readonly projects: ProjectsGatewayPort,
    private readonly directory: UserDirectoryPort,
    private readonly alerts: TodoAlerts,
    private readonly views: TodoViewBuilder,
    private readonly now: () => Date = () => new Date(),
    private readonly plan?: TodoPlan,
    /** How many products the project's BOQ has: the BOQ to-do needs at least one. */
    private readonly boqLineCount?: (projectId: string) => Promise<number>,
  ) {}

  async execute(actor: ActorRef, todoId: string): Promise<TodoView> {
    const { todo, membership, isAdmin } = await this.access.loadTodoForChange(todoId, actor);

    if (!todo.completedAt) {
      if (isLocked(todo)) throw AppError.conflict('This to-do is still waiting for earlier work.');
      if (todo.system?.boq && this.boqLineCount && (await this.boqLineCount(todo.projectId)) === 0)
        throw AppError.conflict('Add the products to the BOQ first, then mark it done.');
      if (todo.system?.measurement && !todo.measurements?.some((m) => m.final))
        throw AppError.conflict('Mark one measurement as Final: that completes this to-do.');
      if (todo.system?.needsFile && todo.files.length === 0 && todo.images.length === 0)
        throw AppError.conflict('Attach the file first, then mark it done.');
      await this.plan?.beforeComplete(actor, todo);
    }

    // Atomic: of two simultaneous taps only one wins, and only the winner announces it.
    const completed = await this.todos.complete(todoId, actor.id, this.now());
    if (completed) {
      const actorName = (await this.directory.find([actor.id]))[0]?.name ?? 'Someone';
      await this.projects.recordActivity(completed.projectId, {
        type: 'TODO_COMPLETED',
        actorId: actor.id,
        data: {
          todoId,
          todoTitle: completed.title,
          ...(completed.system ? { highImpact: completed.system.highImpact } : {}),
        },
        ...(completed.system?.money ? { hidden: true } : {}),
      });
      await this.alerts.completed(completed, actorName, actor.id, membership.name);
      if (completed.system) await this.plan?.sync(completed.projectId);
    }
    const current = completed ?? (await this.todos.findById(todoId)) ?? todo;
    return (
      await this.views.build([current], {
        id: actor.id,
        role: actor.role,
        isLead: actor.isLead,
        isAdmin,
      })
    )[0]!;
  }
}

export class ReopenTodoUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly todos: TodoRepositoryPort,
    private readonly projects: ProjectsGatewayPort,
    private readonly views: TodoViewBuilder,
    private readonly plan?: TodoPlan,
  ) {}

  async execute(actor: ActorRef, todoId: string): Promise<TodoView> {
    const { todo, isAdmin } = await this.access.loadTodoForChange(todoId, actor);
    if (todo.system?.skippedReason && !mayOverride({ ...actor, isAdmin }, todo.system.team))
      throw AppError.forbidden(
        'Only an Admin or the team lead can bring back a to-do marked "Not needed".',
      );
    const reopened = await this.todos.reopen(todoId);
    if (reopened) {
      if (reopened.system?.skippedReason)
        await this.todos.update(todoId, { system: { ...reopened.system, skippedReason: null } });
      await this.projects.recordActivity(reopened.projectId, {
        type: 'TODO_REOPENED',
        actorId: actor.id,
        data: { todoId, todoTitle: reopened.title },
        ...(reopened.system?.money ? { hidden: true } : {}),
      });
      // Reopened by hand: no measurement is the final one any more.
      if (reopened.system?.measurement && reopened.measurements?.some((m) => m.final))
        await this.todos.update(todoId, {
          measurements: reopened.measurements.map((m) => ({ ...m, final: false })),
        });
      await this.plan?.reopened(reopened);
      if (reopened.system) await this.plan?.sync(reopened.projectId);
    }
    const current = reopened ?? (await this.todos.findById(todoId)) ?? todo;
    return (
      await this.views.build([current], {
        id: actor.id,
        role: actor.role,
        isLead: actor.isLead,
        isAdmin,
      })
    )[0]!;
  }
}

export class DeleteTodoUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly todos: TodoRepositoryPort,
    private readonly plan?: TodoPlan,
  ) {}

  async execute(actor: ActorRef, todoId: string): Promise<void> {
    const { todo, isAdmin } = await this.access.loadTodoForChange(todoId, actor);
    if (todo.system)
      throw AppError.conflict('This to-do is locked. An Admin can mark it "Not needed".');
    if (!isAdmin && todo.createdById !== actor.id)
      throw AppError.forbidden('You can only delete to-dos you created.');
    if (todo.charge && !isAdmin && !can(actor.role, 'payments', 'EDIT'))
      throw AppError.forbidden('This extra is charged: ask Accounts or an Admin to remove it.');
    if (!(await this.todos.softDelete(todoId))) throw AppError.notFound('To-do not found.');
    if (todo.charge) await this.plan?.charge(todo, null, actor.id);
    await this.plan?.announceFiles({ ...todo, files: [], images: [] }, actor.id);
  }
}

/**
 * A to-do's own history (assigned, dates, files, done …), oldest first. Payment to-dos' lines are
 * here too: whoever may open the to-do may read them, even though the project chat never shows them.
 */
export class GetTodoHistoryUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly projects: ProjectsGatewayPort,
  ) {}

  async execute(actor: ActorRef, todoId: string): Promise<ProjectActivityDto[]> {
    const { todo } = await this.access.loadTodo(todoId, actor);
    return this.projects.history(todo.projectId, todoId);
  }
}

export class GetTodoUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly views: TodoViewBuilder,
  ) {}

  async execute(actor: ActorRef, todoId: string): Promise<TodoView> {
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

export class ListTodosUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly todos: TodoRepositoryPort,
    private readonly views: TodoViewBuilder,
    private readonly plan?: TodoPlan,
  ) {}

  async execute(actor: ActorRef, projectId: string, query: ListTodosQueryDto): Promise<TodoView[]> {
    await this.access.forProject(projectId, actor);
    // Picks up a department that joined the project after its to-do opened.
    await this.plan?.sync(projectId);
    const items = await this.todos.list({
      projectId,
      listId: query.listId,
      status: query.status,
      assigneeId: query.assignee === 'me' ? actor.id : query.assignee,
    });
    return this.views.build(
      items.filter((t) => this.access.canSee(actor, t)),
      { id: actor.id, role: actor.role, isLead: actor.isLead, isAdmin: this.access.isAdmin(actor) },
    );
  }
}

/** People of the to-do's department who are not on the project yet; empty for anyone who may not add them. */
export class ListTodoCandidatesUseCase {
  constructor(
    private readonly access: TodoAccessService,
    private readonly projects: ProjectsGatewayPort,
    private readonly directory: UserDirectoryPort,
  ) {}

  async execute(actor: ActorRef, todoId: string): Promise<Array<{ id: string; name: string }>> {
    const { todo, membership } = await this.access.loadTodo(todoId, actor);
    const team = teamOf(todo);
    if (!team || membership.stage === 'CLOSED') return [];
    const leadIds = (await this.projects.basics(todo.projectId))?.leadIds ?? [];
    if (!mayBringIn(actor, team, leadIds)) return [];
    const here = new Set([...membership.memberIds, ...membership.pendingMemberIds]);
    return (await this.directory.withRole(team))
      .filter((u) => !here.has(u.id))
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
