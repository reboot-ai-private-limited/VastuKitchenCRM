import type {
  CreateTodoBodyDto,
  CreateTodoListBodyDto,
  ListTodosQueryDto,
  MyTodoDto,
  MyTodosQueryDto,
  RoleName,
  TodoDto,
  TodoListDto,
  UpdateTodoBodyDto,
} from '@vastu/contracts';
import type { OperationOptions } from '@/shared/idempotency/operationIdempotency.js';

export interface OverdueTodoState {
  id: string;
  title: string;
  projectId: string;
  projectName: string;
  /** `YYYY-MM-DD`. */
  dueOn: string;
  assigneeIds: string[];
  createdById: string;
}

/** The only thing another module may import from `todos/`. */
export interface TodosPublicContract {
  /** The design was approved: tick that to-do and open what waits for it. */
  onDesignApproved(projectId: string): Promise<void>;
  /** The customer's sales person changed: an open Handover to-do moves to them. */
  onSalesOwnerChanged(projectId: string, ownerId: string): Promise<void>;
  /** Money was recorded or removed: finish or reopen the payment to-dos. */
  /** Moves a project run by hand in Production onto to-dos, keeping what is finished. */
  adoptProduction(projectId: string, byId: string): Promise<void>;
  onPaymentsChanged(projectId: string): Promise<void>;
  /** The project types a lead's interests point at (live ones only), in list order. */
  suggestProjectTypes(interests: string[]): Promise<Array<{ projectTypeId: string; name: string }>>;
  /** Every live project type, with the interests that point at it. */
  liveProjectTypes(): Promise<Array<{ id: string; interestKeys: string[] }>>;
  /** Stock for the project's BOQ changed: let the to-dos that finish by themselves look again. */
  onStockChanged(projectId: string): Promise<void>;
  /** The project's BOQ to-do, if its list has one: done means the BOQ is locked. */
  getBoqTodo(projectId: string): Promise<{ id: string; completed: boolean } | null>;
  /** The project's Dispatch step. `released`: its turn has come, so goods may leave. */
  getDispatchTodo(
    projectId: string,
  ): Promise<{ id: string; title: string; completed: boolean; released: boolean } | null>;
  /** Projects whose Dispatch step is open; `includeLocked` adds those still waiting their turn. */
  /** The Dispatch step that goods are not yet due for; null when due, done, not needed or absent. */
  dispatchPending(projectId: string): Promise<{ todoId: string; title: string } | null>;
  dispatchReady(includeLocked: boolean): Promise<string[]>;
  /** For a project from before the measurement step. False when it was left alone. */
  addMeasurementStep(projectId: string, byId: string): Promise<boolean>;
  /** A project was made: give it the master to-dos, if that is switched on. */
  onProjectCreated(projectId: string, byId: string): Promise<void>;
  /**
   * Open to-dos that are past due (by the business calendar) and not more than `lookbackDays` past
   * it, oldest first, at most `limit`.
   */
  findOverdue(window: { lookbackDays: number; limit: number }): Promise<OverdueTodoState[]>;
  /** To-dos ticked off in `[from, to)`, per the person who ticked them. */
  completedCounts(from: Date, to: Date): Promise<Array<{ userId: string; done: number }>>;
  listMyTodos(
    actor: { id: string; role: RoleName; isLead?: boolean },
    query: MyTodosQueryDto,
  ): Promise<MyTodoDto[]>;
  listLists(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    archived?: boolean,
  ): Promise<TodoListDto[]>;
  createList(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    body: CreateTodoListBodyDto,
  ): Promise<TodoListDto>;
  listTodos(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    query: ListTodosQueryDto,
  ): Promise<TodoDto[]>;
  createTodo(
    actor: { id: string; role: RoleName; isLead?: boolean },
    listId: string,
    body: CreateTodoBodyDto,
    opts?: OperationOptions,
  ): Promise<TodoDto>;
  updateTodo(
    actor: { id: string; role: RoleName; isLead?: boolean },
    todoId: string,
    body: UpdateTodoBodyDto,
  ): Promise<TodoDto>;
  completeTodo(
    actor: { id: string; role: RoleName; isLead?: boolean },
    todoId: string,
  ): Promise<TodoDto>;
  reopenTodo(
    actor: { id: string; role: RoleName; isLead?: boolean },
    todoId: string,
  ): Promise<TodoDto>;
  deleteTodo(
    actor: { id: string; role: RoleName; isLead?: boolean },
    todoId: string,
  ): Promise<void>;
}
