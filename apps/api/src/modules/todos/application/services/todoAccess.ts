import type { RoleName } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type {
  ActorRef,
  Membership,
  ProjectsGatewayPort,
  TodoListRepositoryPort,
  TodoRepositoryPort,
  UserDirectoryPort,
} from '../../domain/ports.js';
import type { Todo, TodoList } from '../../domain/todo.entity.js';

export interface TodoAccess {
  todo: Todo;
  membership: Membership;
  isAdmin: boolean;
}

/**
 * To-dos are TEAM-only: the Admin and the project's members. Anyone else (including the project's
 * customer) is told "not found", so ids cannot be probed.
 */
export class TodoAccessService {
  constructor(
    private readonly todos: TodoRepositoryPort,
    private readonly lists: TodoListRepositoryPort,
    private readonly projects: ProjectsGatewayPort,
    private readonly seesMoney: (actor: ActorRef) => boolean = (actor) => actor.role === 'ADMIN',
  ) {}

  /** Payment to-dos exist only for people who may see payments. */
  canSee(actor: ActorRef, todo: Todo): boolean {
    return !todo.system?.money || this.seesMoney(actor);
  }

  isAdmin(actor: ActorRef): boolean {
    return actor.role === 'ADMIN';
  }

  forProject(projectId: string, actor: ActorRef): Promise<Membership> {
    return this.projects.membership(actor, projectId);
  }

  async loadList(
    listId: string,
    actor: ActorRef,
  ): Promise<{ list: TodoList; membership: Membership }> {
    const list = await this.lists.findById(listId);
    if (!list) throw AppError.notFound('List not found.');
    return { list, membership: await this.projects.membership(actor, list.projectId) };
  }

  /** Like `loadTodo`, for anything that changes it: a closed project is read-only. */
  async loadTodoForChange(todoId: string, actor: ActorRef): Promise<TodoAccess> {
    const access = await this.loadTodo(todoId, actor);
    assertOpen(access.membership);
    return access;
  }

  async loadTodo(todoId: string, actor: ActorRef): Promise<TodoAccess> {
    const todo = await this.todos.findById(todoId);
    if (!todo || !this.canSee(actor, todo)) throw AppError.notFound('To-do not found.');
    const membership = await this.projects.membership(actor, todo.projectId);
    return { todo, membership, isAdmin: this.isAdmin(actor) };
  }
}

export function assertOpen(membership: Membership): void {
  if (membership.stage === 'CLOSED')
    throw AppError.conflict('This project is closed. Reopen it to change its to-dos.');
}

/**
 * Assignees and the "notify when done" people must be able to open the to-do: active staff who are
 * members of the project, or an Admin. Otherwise someone would get an alert they cannot follow.
 * People waiting for payment clearance (Dispatch, Installation) may be chosen too: their alerts
 * wait until they join.
 */
export async function assertPeople(
  directory: UserDirectoryPort,
  membership: Membership,
  ids: string[],
  field: 'assigneeIds' | 'notifyOnDoneIds',
): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return unique;
  const found = new Map((await directory.find(unique)).map((u) => [u.id, u]));
  unique.forEach((id, index) => {
    const user = found.get(id);
    const allowed =
      !!user &&
      user.active &&
      user.role !== 'CUSTOMER' &&
      (user.role === 'ADMIN' ||
        membership.memberIds.includes(id) ||
        membership.pendingMemberIds.includes(id));
    if (!allowed) {
      throw AppError.badRequest('Choose people who are on this project.', [
        { path: [field, index], message: 'Not an active member of this project' },
      ]);
    }
  });
  return unique;
}

/**
 * Who may bring someone new onto the project by giving them a to-do: the Admin, the department's
 * head, or the project's lead for that department.
 */
export const mayBringIn = (actor: ActorRef, team: string, leadIds: string[]): boolean =>
  actor.role === 'ADMIN' ||
  (actor.role === team && (actor.isLead === true || leadIds.includes(actor.id)));

/** The to-do's department: a master to-do's team, or an extra requirement's. */
export const teamOf = (todo: Todo): RoleName | null =>
  (todo.system?.team ?? (todo.extraTeam as RoleName | null | undefined)) || null;
