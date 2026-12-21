import type {
  DesignStage,
  NotificationRefDto,
  NotificationType,
  ProjectActivityDto,
  ProjectActivityType,
  ProjectStage,
  ProjectTypeDto,
  RoleName,
  TodoMasterDto,
} from '@vastu/contracts';
import type {
  NewTodo,
  NewTodoComment,
  NewTodoList,
  OverdueWindow,
  Todo,
  TodoComment,
  TodoList,
  TodoListFilter,
  TodoPatch,
  TodoStatusFilter,
} from './todo.entity.js';

export interface TodoListRepositoryPort {
  create(list: NewTodoList): Promise<TodoList>;
  findById(id: string): Promise<TodoList | null>;
  findByIds(ids: string[]): Promise<TodoList[]>;
  update(id: string, patch: Partial<Pick<TodoList, 'name' | 'archived'>>): Promise<TodoList | null>;
  /** In the order they were made. */
  listByProject(projectId: string, includeArchived: boolean): Promise<TodoList[]>;
}

export interface TodoRepositoryPort {
  create(todo: NewTodo): Promise<Todo>;
  /** A to-do that has not been deleted. */
  findById(id: string): Promise<Todo | null>;
  update(id: string, patch: TodoPatch): Promise<Todo | null>;
  /** Marks completed if it is not yet, atomically. Null when it was already completed (or is gone). */
  complete(id: string, byId: string, at: Date): Promise<Todo | null>;
  /** Marks open again if it is completed, atomically. Null when it was not completed. */
  reopen(id: string): Promise<Todo | null>;
  softDelete(id: string): Promise<boolean>;
  list(filter: TodoListFilter): Promise<Todo[]>;
  /** Open / done to-do counts per list, for "3/8 completed". */
  countsByList(projectId: string): Promise<Map<string, { open: number; done: number }>>;
  /** Everything assigned to a person, across projects (capped). */
  listAssigned(userId: string, status: TodoStatusFilter): Promise<Todo[]>;
  /** Every to-do on every project (an Admin's overview), newest first, capped. */
  listAll(status: TodoStatusFilter): Promise<Todo[]>;
  findOverdue(window: OverdueWindow): Promise<Todo[]>;
  /** Not-done master to-dos with this key across projects (capped); locked ones only if asked. */
  listReady(key: string, includeLocked?: boolean): Promise<Todo[]>;
  /** Open (or, with `includeLocked`, any waiting) Dispatch steps: the flagged ones, else the built-in one. */
  listReadyDispatch(includeLocked?: boolean): Promise<Todo[]>;
  adjustCommentCount(id: string, delta: 1 | -1): Promise<void>;
}

export interface TodoMasterRepositoryPort {
  /** A project type's saved master list, or the built-in default for the original type. */
  get(typeId?: string): Promise<TodoMasterDto>;
  save(master: TodoMasterDto, typeId?: string): Promise<void>;
}

export interface ProjectTypeRepositoryPort {
  /** Every project type, original first. */
  listTypes(): Promise<ProjectTypeDto[]>;
  findType(typeId: string): Promise<ProjectTypeDto | null>;
  createType(input: { id: string; name: string; interestKeys: string[]; master: TodoMasterDto }): Promise<ProjectTypeDto>;
  updateType(
    typeId: string,
    patch: { name?: string; interestKeys?: string[]; archived?: boolean },
  ): Promise<ProjectTypeDto | null>;
}

export interface TodoCommentRepositoryPort {
  create(comment: NewTodoComment): Promise<TodoComment>;
  findById(id: string): Promise<TodoComment | null>;
  softDelete(id: string): Promise<boolean>;
  /** The whole thread, oldest first. */
  listByTodo(todoId: string): Promise<TodoComment[]>;
}

export interface ActorRef {
  id: string;
  role: RoleName;
  /** Team leader / department head (ADR-0009 rev. 2). */
  isLead?: boolean | undefined;
}

export interface Membership {
  id: string;
  name: string;
  memberIds: string[];
  /** Assigned, but join only once payment is cleared (Dispatch, Installation). */
  pendingMemberIds: string[];
  stage: ProjectStage;
}

export interface ProjectBasics {
  id: string;
  name: string;
  stage: ProjectStage;
  designStage: DesignStage;
  /** The lead it came from, if any. */
  leadId?: string | null;
  /** Which master to-do list the project was given. Null: the original one. */
  projectTypeId?: string | null;
  memberIds: string[];
  /** One team lead per department. */
  leadIds: string[];
  /** Assigned, but join only once payment is cleared (Dispatch, Installation). */
  pendingMemberIds: string[];
}

/** What to-dos needs from projects (the adapter wraps projects' public contract). */
export interface ProjectsGatewayPort {
  /** Admin or member, else NOT FOUND (the customer has no to-dos). */
  membership(actor: ActorRef, projectId: string): Promise<Membership>;
  recordActivity(
    projectId: string,
    activity: {
      type: ProjectActivityType;
      actorId: string | null;
      data: Record<string, unknown>;
      /** Kept out of the project chat (payment to-dos); still in the to-do's own history. */
      hidden?: boolean;
    },
  ): Promise<void>;
  /** One to-do's history lines, oldest first. No access check: the caller has done it. */
  history(projectId: string, todoId: string): Promise<ProjectActivityDto[]>;
  /** Sets the design to Approved as `actor`, with the projects module's own permission check. */
  approveDesign(actor: ActorRef, projectId: string): Promise<void>;
  /** Design marked "Not needed" on its to-do, or brought back. */
  setDesignNotNeeded(projectId: string, notNeeded: boolean): Promise<void>;
  setDesignProgress(projectId: string, stage: 'NOT_STARTED' | 'IN_DESIGN' | 'SHARED'): Promise<void>;
  /** Handover: closes the project like the Close button (needs the Final Delivery post). */
  close(actor: ActorRef, projectId: string): Promise<void>;
  /** Puts the customer's sales person on the project and says who they are. */
  joinSalesOwner(projectId: string): Promise<string | null>;
  /** Puts a staff member on their department's team, replacing nobody. No access check. */
  addToTeam(projectId: string, userId: string, byId: string | null): Promise<void>;
  /** No access check: for the system's own work. */
  basics(projectId: string): Promise<ProjectBasics | null>;
  /** The projects `actor` may use as staff, with names. */
  accessible(actor: ActorRef, projectIds: string[]): Promise<Array<{ id: string; name: string }>>;
  /** Names of projects, whoever asks (for reminders). */
  names(projectIds: string[]): Promise<Array<{ id: string; name: string }>>;
}

export interface ProductionSnapshot {
  items: Array<{
    key: string;
    done: boolean;
    dueOn: string | null;
    files: Array<{ publicId: string; fileName: string; resourceType: 'image' | 'raw' }>;
  }>;
}

/** The files a to-do holds now, for the project's Docs. */
export interface TodoFilesChange {
  projectId: string;
  todoId: string;
  title: string;
  tag: 'PRODUCTION' | 'EXTRA' | null;
  /** A payment to-do: only people who may see money. */
  restricted: boolean;
  /** False when the Admin switched Docs off: new files are not added, removed ones still go. */
  add: boolean;
  byId: string;
  files: Array<{ publicId: string; fileName: string; resourceType: 'image' | 'raw' }>;
}

/** What to-dos needs from Production (payments, extra requirements, the mirrored record). */
export interface ProductionPort {
  state(projectId: string): Promise<{
    inProduction: boolean;
    driven: boolean;
    paid: number;
    /** The order value; null until someone sets it. */
    orderValue: number | null;
    openRequirements: number;
  }>;
  /** What a hand-run Production record has finished, to carry over into to-dos. */
  snapshot(projectId: string): Promise<ProductionSnapshot>;
  /** From now on the record follows the to-dos. */
  takeOver(projectId: string): Promise<void>;
  /** Adds (or with null, drops) an extra's price; false before Production has a record. */
  setCharge(
    projectId: string,
    todoId: string,
    label: string,
    amount: number | null,
    about?: { description?: string | null; byId?: string | null },
  ): Promise<boolean>;
  mirror(
    projectId: string,
    byId: string,
    todos: Array<{ key: string; done: boolean; dueOn: string | null }>,
  ): Promise<void>;
}

export interface DirectoryUser {
  id: string;
  name: string;
  role: RoleName;
  active: boolean;
  /** Department head. Only filled by `withRole`. */
  isLead?: boolean | undefined;
}

export interface UserDirectoryPort {
  find(ids: string[]): Promise<DirectoryUser[]>;
  adminIds(): Promise<string[]>;
  /** Active staff of one department (role), heads marked. */
  withRole(role: RoleName): Promise<DirectoryUser[]>;
}

export interface Alert {
  type: NotificationType;
  title: string;
  body: string;
  ref: NotificationRefDto;
}

/** Delivers alerts. It must never throw: a notification problem must not fail the change that caused it. */
export interface AlertSenderPort {
  send(userIds: string[], alert: Alert): Promise<void>;
}

/** "Today" as a `YYYY-MM-DD` date in the business timezone. */
export type BusinessToday = (now: Date) => string;

/** A measurement taken while the project was still a lead. */
export interface LeadMeasurement {
  id: string;
  note: string | null;
  userId: string;
  at: Date;
  files: Array<{ publicId: string; fileName: string; resourceType: 'image' | 'raw' | 'video' }>;
}
