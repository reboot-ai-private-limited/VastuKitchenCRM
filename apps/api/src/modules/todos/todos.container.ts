import type { Router } from 'express';
import { suggestProjectTypes } from '@vastu/contracts';
import { env } from '@/config/env.js';
import { isDispatchStep, isLocked } from './domain/plan.rules.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { LeadMeasurement } from './domain/ports.js';
import { MeasurementsUseCase } from './application/usecases/measurements.usecases.js';
import { can, hidesMoney } from '@/shared/access/permissions.js';
import { projectTodoFilesFolder } from '@/shared/storage/folders.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { NotificationsPublicContract } from '@/modules/notifications/notifications.public.js';
import type { OperationsPublicContract } from '@/modules/operations/operations.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { EventBus } from '@/shared/events/appEvents.js';
import { withOperationIdempotency } from '@/shared/idempotency/operationIdempotency.js';
import { buildTodoRagDoc } from '@/shared/rag/ragDocuments.js';
import { todayIn } from '@/shared/time/businessDate.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { TodoAccessService } from './application/services/todoAccess.js';
import { TodoAlerts } from './application/services/todoAlerts.js';
import { TodoViewBuilder } from './application/services/todoViews.js';
import {
  CreateTodoCommentUseCase,
  DeleteTodoCommentUseCase,
  ListTodoCommentsUseCase,
} from './application/usecases/comments.usecases.js';
import {
  CreateTodoListUseCase,
  ListTodoListsUseCase,
  UpdateTodoListUseCase,
} from './application/usecases/lists.usecases.js';
import { MyTodosUseCase } from './application/usecases/mine.usecase.js';
import { FindOverdueTodosUseCase } from './application/usecases/overdue.usecase.js';
import {
  CompleteTodoUseCase,
  CreateTodoUseCase,
  DeleteTodoUseCase,
  GetTodoHistoryUseCase,
  ListTodoCandidatesUseCase,
  GetTodoUseCase,
  ListTodosUseCase,
  ReopenTodoUseCase,
  UpdateTodoUseCase,
} from './application/usecases/todos.usecases.js';
import { TodoPlan } from './application/services/todoPlan.js';
import {
  AddMasterTodosUseCase,
  OverrideTodoUseCase,
  TodoMasterUseCase,
} from './application/usecases/plan.usecases.js';
import {
  IdentityUserDirectory,
  NotificationsAlertSender,
  OperationsProduction,
  ProjectsGateway,
} from './infrastructure/gateways.adapter.js';
import {
  MongoTodoCommentRepository,
  MongoTodoListRepository,
  MongoTodoMasterRepository,
  MongoTodoRepository,
  countCompletedByUser,
} from './infrastructure/mongoTodo.adapters.js';
import * as c from './interface/todos.controller.js';
import { toMyTodoDto, toTodoDto, toTodoListDto } from './interface/todos.mapper.js';
import { buildTodosRouter } from './interface/todos.route.js';
import type { TodosPublicContract } from './todos.public.js';

export interface TodosContainer {
  contract: TodosPublicContract;
  /** Mounted at `/api`: the router's paths are complete (`/projects/:id/todos`, `/todos/:id` …). */
  buildRouter: () => Router;
}

export interface TodosDeps {
  /** Other modules' public contracts: the only ways to-dos reaches them. */
  projects: ProjectsPublicContract;
  identity: IdentityPublicContract;
  notifications: NotificationsPublicContract;
  storage: StoragePort;
  operations: OperationsPublicContract;
  /** How many products a project's BOQ has. Asked per call, so the BOQ module can be built after to-dos. */
  boqLineCount?: (projectId: string) => Promise<number>;
  /** Is every product of the project's BOQ ready (null: no BOQ)? Same lazy wiring as `boqLineCount`. */
  boqReady?: (projectId: string) => Promise<boolean | null>;
  events?: EventBus;
  /** Measurements taken on the lead a project came from. */
  leadMeasurements?: (leadId: string) => Promise<LeadMeasurement[]>;
  audit?: AuditPublicContract;
}

export function buildTodosContainer(deps: TodosDeps): TodosContainer {
  // 1. Adapters
  const lists = new MongoTodoListRepository();
  const rawTodos = new MongoTodoRepository();
  const rawComments = new MongoTodoCommentRepository();
  const projects = new ProjectsGateway(deps.projects);
  const directory = new IdentityUserDirectory(deps.identity);
  const sender = new NotificationsAlertSender(deps.notifications);

  const emitTodoRagById = async (todoId: string) => {
    if (!deps.events) return;
    const todo = await rawTodos.findById(todoId);
    if (!todo) return;
    const [projNames, todoComments] = await Promise.all([
      projects.names([todo.projectId]),
      rawComments.listByTodo(todoId),
    ]);
    deps.events.emit(
      'rag.documentChanged',
      buildTodoRagDoc({
        id: todo.id,
        projectId: todo.projectId,
        projectName: projNames[0]?.name ?? null,
        title: todo.title,
        notes: todo.notes,
        dueOn: todo.dueOn,
        completed: todo.completedAt !== null,
        comments: todoComments.map((cm) => cm.text ?? '').filter(Boolean),
      }),
    );
  };

  const todos: typeof rawTodos = {
    create: async (input) => {
      const created = await rawTodos.create(input);
      void emitTodoRagById(created.id);
      return created;
    },
    findById: (id) => rawTodos.findById(id),
    update: async (id, patch) => {
      const updated = await rawTodos.update(id, patch);
      if (updated) void emitTodoRagById(updated.id);
      return updated;
    },
    complete: async (id, byId, at) => {
      const updated = await rawTodos.complete(id, byId, at);
      if (updated) void emitTodoRagById(updated.id);
      return updated;
    },
    reopen: async (id) => {
      const updated = await rawTodos.reopen(id);
      if (updated) void emitTodoRagById(updated.id);
      return updated;
    },
    softDelete: async (id) => {
      const deleted = await rawTodos.softDelete(id);
      if (deleted) {
        deps.events?.emit('rag.documentDeleted', { sourceType: 'TODO', entityId: id });
      }
      return deleted;
    },
    list: (f) => rawTodos.list(f),
    countsByList: (projectId) => rawTodos.countsByList(projectId),
    listAssigned: (userId, status) => rawTodos.listAssigned(userId, status),
    listAll: (status) => rawTodos.listAll(status),
    listReady: (key, includeLocked) => rawTodos.listReady(key, includeLocked),
    listReadyDispatch: (includeLocked) => rawTodos.listReadyDispatch(includeLocked),
    findOverdue: (w) => rawTodos.findOverdue(w),
    adjustCommentCount: (id, delta) => rawTodos.adjustCommentCount(id, delta),
  };

  const comments: typeof rawComments = {
    create: async (input) => {
      const created = await rawComments.create(input);
      void emitTodoRagById(created.todoId);
      return created;
    },
    findById: (id) => rawComments.findById(id),
    softDelete: async (id) => {
      const target = await rawComments.findById(id);
      const deleted = await rawComments.softDelete(id);
      if (deleted && target) void emitTodoRagById(target.todoId);
      return deleted;
    },
    listByTodo: (todoId) => rawComments.listByTodo(todoId),
  };

  // 2. Services and use cases, depending only on ports
  const today = (now: Date) => todayIn(env.BUSINESS_TIMEZONE, now);
  const access = new TodoAccessService(todos, lists, projects, (actor) => !hidesMoney(actor.role));
  const alerts = new TodoAlerts(
    sender,
    async (projectId) => (await projects.basics(projectId))?.pendingMemberIds ?? [],
  );
  const views = new TodoViewBuilder(directory, deps.storage, today, undefined, (projectId) =>
    rawTodos.list({ projectId, status: 'all' }),
  );
  const master = new MongoTodoMasterRepository();
  const plan = new TodoPlan(
    master,
    todos,
    lists,
    projects,
    directory,
    alerts,
    today,
    undefined,
    new OperationsProduction(deps.operations),
    async (change) => {
      deps.events?.emit('todo.filesChanged', change);
    },
    deps.boqReady,
  );
  const override = new OverrideTodoUseCase(
    access,
    todos,
    projects,
    plan,
    views,
    undefined,
    (actor) => can(actor.role, 'payments', 'EDIT'),
  );

  const overdue = new FindOverdueTodosUseCase(todos, projects, today);
  const listLists = new ListTodoListsUseCase(access, lists, todos);
  const createList = new CreateTodoListUseCase(access, lists);
  const listTodos = new ListTodosUseCase(access, todos, views, plan);
  const createTodo = new CreateTodoUseCase(
    access,
    todos,
    projects,
    directory,
    deps.storage,
    alerts,
    views,
    plan,
  );
  const mine = new MyTodosUseCase(todos, lists, projects, views, today, undefined, (actor, todo) =>
    access.canSee(actor, todo),
  );
  const completeTodo = new CompleteTodoUseCase(
    access,
    todos,
    projects,
    directory,
    alerts,
    views,
    undefined,
    plan,
    deps.boqLineCount,
  );
  const updateTodo = new UpdateTodoUseCase(
    access,
    todos,
    lists,
    projects,
    directory,
    deps.storage,
    alerts,
    views,
    plan,
    completeTodo,
  );
  const reopenTodo = new ReopenTodoUseCase(access, todos, projects, views, plan);
  const deleteTodo = new DeleteTodoUseCase(access, todos, plan);
  const measurements = new MeasurementsUseCase({
    access,
    todos,
    projects,
    directory,
    storage: deps.storage,
    alerts,
    views,
    plan,
    complete: completeTodo,
    reopen: reopenTodo,
    leadMeasurements: deps.leadMeasurements,
    audit: deps.audit,
  });

  return {
    contract: {
      adoptProduction: (projectId, byId) => plan.adopt(projectId, byId),
      addMeasurementStep: (projectId, byId) => plan.addMeasurementStep(projectId, byId),
      getDispatchTodo: async (projectId) => {
        const all = await rawTodos.list({ projectId, status: 'all' });
        const t = all.find((x) => isDispatchStep(x, all));
        return t
          ? {
              id: t.id,
              title: t.title,
              completed: t.completedAt !== null,
              released: t.completedAt !== null || (!isLocked(t) && !t.system!.skippedReason),
            }
          : null;
      },
      dispatchPending: async (projectId) => {
        const all = await rawTodos.list({ projectId, status: 'all' });
        const t = all.find((x) => isDispatchStep(x, all));
        return t && t.completedAt === null && isLocked(t) && !t.system!.skippedReason ? { todoId: t.id, title: t.title } : null;
      },
      dispatchReady: async (includeLocked) =>
        [...new Set((await rawTodos.listReadyDispatch(includeLocked)).map((t) => t.projectId))],
      onDesignApproved: (projectId) => plan.sync(projectId),
      onSalesOwnerChanged: (projectId, ownerId) => plan.reassignHandover(projectId, ownerId),
      onPaymentsChanged: (projectId) => plan.sync(projectId),
      onProjectCreated: (projectId, byId) => plan.onProjectCreated(projectId, byId),
      onStockChanged: (projectId) => plan.sync(projectId),
      getBoqTodo: async (projectId) => {
        const t = (await rawTodos.list({ projectId, status: 'all' })).find((x) => x.system?.boq);
        return t ? { id: t.id, completed: !!t.completedAt } : null;
      },
      suggestProjectTypes: async (interests) => suggestProjectTypes(interests, await master.listTypes()),
      liveProjectTypes: async () => (await master.listTypes()).filter((t) => !t.archived),
      findOverdue: (window) => overdue.execute(window),
      completedCounts: (from, to) => countCompletedByUser(from, to),
      listMyTodos: async (actor, query) => (await mine.execute(actor, query)).map(toMyTodoDto),
      listLists: async (actor, projectId, archived = false) =>
        (await listLists.execute(actor, projectId, archived)).map(toTodoListDto),
      createList: async (actor, projectId, body) =>
        toTodoListDto(await createList.execute(actor, projectId, body)),
      listTodos: async (actor, projectId, query) =>
        (await listTodos.execute(actor, projectId, query)).map(toTodoDto),
      createTodo: (actor, listId, body, opts) =>
        withOperationIdempotency('todos.createTodo', actor.id, opts?.idempotencyKey, async () =>
          toTodoDto(await createTodo.execute(actor, listId, body)),
        ),
      updateTodo: async (actor, todoId, body) =>
        toTodoDto(await updateTodo.execute(actor, todoId, body)),
      completeTodo: async (actor, todoId) => toTodoDto(await completeTodo.execute(actor, todoId)),
      reopenTodo: async (actor, todoId) => toTodoDto(await reopenTodo.execute(actor, todoId)),
      deleteTodo: (actor, todoId) => deleteTodo.execute(actor, todoId),
    },
    buildRouter: () =>
      buildTodosRouter({
        ...c.makePlan(
          new TodoMasterUseCase(master),
          new AddMasterTodosUseCase(access, plan),
          override,
          async (actor, projectId) => {
            await access.forProject(projectId, actor);
            return deps.storage.signFileUpload(
              projectTodoFilesFolder(deps.storage.rootFolder, projectId),
            );
          },
        ),
        listLists: c.makeListLists(listLists),
        createList: c.makeCreateList(createList),
        updateList: c.makeUpdateList(new UpdateTodoListUseCase(access, lists, todos)),
        listTodos: c.makeListTodos(listTodos),
        createTodo: c.makeCreateTodo(createTodo),
        mine: c.makeMine(mine),
        getTodo: c.makeGetTodo(new GetTodoUseCase(access, views)),
        history: c.makeTodoHistory(new GetTodoHistoryUseCase(access, projects)),
        candidates: c.makeTodoCandidates(
          new ListTodoCandidatesUseCase(access, projects, directory),
        ),
        updateTodo: c.makeUpdateTodo(updateTodo),
        ...c.makeMeasurements(measurements),
        complete: c.makeCompleteTodo(completeTodo),
        reopen: c.makeReopenTodo(reopenTodo),
        deleteTodo: c.makeDeleteTodo(deleteTodo),
        listComments: c.makeListComments(
          new ListTodoCommentsUseCase(access, comments, directory, deps.storage),
        ),
        createComment: c.makeCreateComment(
          new CreateTodoCommentUseCase(access, comments, todos, directory, alerts, deps.storage),
        ),
        deleteComment: c.makeDeleteComment(new DeleteTodoCommentUseCase(access, comments, todos)),
      }),
  };
}
