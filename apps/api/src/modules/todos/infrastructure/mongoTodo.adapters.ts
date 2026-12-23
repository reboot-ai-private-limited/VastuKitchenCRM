import { Types, isValidObjectId, type HydratedDocument } from 'mongoose';
import {
  DEFAULT_PROJECT_TYPE_ID,
  DEFAULT_TODO_MASTER,
  withDispatchFlag,
  type ProjectTypeDto,
  type TodoMasterDto,
} from '@vastu/contracts';
import type {
  TodoCommentRepositoryPort,
  TodoListRepositoryPort,
  ProjectTypeRepositoryPort,
  TodoMasterRepositoryPort,
  TodoRepositoryPort,
} from '../domain/ports.js';
import type {
  NewTodo,
  NewTodoComment,
  NewTodoList,
  OverdueWindow,
  SystemTodo,
  Todo,
  TodoComment,
  TodoList,
  TodoListFilter,
  TodoPatch,
  TodoStatusFilter,
} from '../domain/todo.entity.js';
import {
  TodoCommentModel,
  TodoListModel,
  TodoMasterModel,
  TodoModel,
  type TodoCommentDoc,
  type TodoDoc,
  type TodoListDoc,
} from './todo.schemas.js';

const idOrNull = (v: { toString(): string } | null): string | null => (v ? v.toString() : null);

const toList = (d: HydratedDocument<TodoListDoc>): TodoList => ({
  id: d.id as string,
  projectId: d.projectId.toString(),
  name: d.name,
  archived: d.archived,
  createdById: d.createdById.toString(),
  createdAt: d.createdAt,
});

const toTodo = (d: HydratedDocument<TodoDoc>): Todo => ({
  id: d.id as string,
  projectId: d.projectId.toString(),
  listId: d.listId.toString(),
  title: d.title,
  notes: d.notes,
  images: d.images.map((i) => ({
    publicId: i.publicId,
    width: i.width,
    height: i.height,
    bytes: i.bytes,
  })),
  assigneeIds: d.assigneeIds.map((a) => a.toString()),
  notifyOnDoneIds: d.notifyOnDoneIds.map((a) => a.toString()),
  dueOn: d.dueOn,
  completedById: idOrNull(d.completedById),
  completedAt: d.completedAt,
  createdById: d.createdById.toString(),
  commentCount: d.commentCount,
  files: (d.files ?? []).map((f) => ({
    addedById: f.addedById ?? null,
    addedAt: f.addedAt ?? null,
    publicId: f.publicId,
    fileName: f.fileName,
    resourceType: f.resourceType,
  })),
  system: d.system ? toSystem(d.system) : null,
  siteRequirement: d.siteRequirement ?? false,
  extraTeam: d.extraTeam ?? null,
  charge: d.charge ?? null,
  measurements: (d.measurements ?? []).map((m) => ({
    id: m.id,
    title: m.title,
    note: m.note ?? null,
    files: m.files.map((f) => ({ publicId: f.publicId, fileName: f.fileName, resourceType: f.resourceType })),
    byId: m.byId,
    at: m.at,
    final: m.final,
    leadEntryId: m.leadEntryId ?? null,
  })),
  createdAt: d.createdAt,
});

export const toSystem = (s: SystemTodo): SystemTodo => ({
  key: s.key,
  team: s.team,
  waitsFor: [...s.waitsFor],
  stage: s.stage ?? null,
  boq: s.boq ?? false,
  measurement: s.measurement ?? false,
  dispatch: s.dispatch ?? false,
  autoFrom: s.autoFrom ?? null,
  dueFrom: s.dueFrom,
  dueDays: s.dueDays,
  assign: s.assign,
  personId: s.personId,
  needsFile: s.needsFile,
  highImpact: s.highImpact,
  money: s.money,
  paymentPercent: s.paymentPercent ?? null,
  clearedReason: s.clearedReason ?? null,
  keepInDocs: s.keepInDocs ?? true,
  ...(s.statuses ? { statuses: [...s.statuses] } : {}),
  status: s.status ?? null,
  openedAt: s.openedAt,
  overrideReason: s.overrideReason,
  skippedReason: s.skippedReason,
  checkAgain: s.checkAgain,
});

const toComment = (d: HydratedDocument<TodoCommentDoc>): TodoComment => ({
  id: d.id as string,
  todoId: d.todoId.toString(),
  projectId: d.projectId.toString(),
  authorId: d.authorId.toString(),
  text: d.text,
  images: d.images.map((i) => ({
    publicId: i.publicId,
    width: i.width,
    height: i.height,
    bytes: i.bytes,
  })),
  createdAt: d.createdAt,
});

/** At most this many to-dos are returned for one person's "my assignments". */
const MINE_LIMIT = 500;

export class MongoTodoListRepository implements TodoListRepositoryPort {
  async create(list: NewTodoList): Promise<TodoList> {
    return toList(await TodoListModel.create({ ...list, position: Date.now() }));
  }

  async findById(id: string): Promise<TodoList | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await TodoListModel.findById(id);
    return doc ? toList(doc) : null;
  }

  async findByIds(ids: string[]): Promise<TodoList[]> {
    const valid = ids.filter((id) => isValidObjectId(id));
    return (await TodoListModel.find({ _id: { $in: valid } })).map(toList);
  }

  async update(
    id: string,
    patch: Partial<Pick<TodoList, 'name' | 'archived'>>,
  ): Promise<TodoList | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await TodoListModel.findByIdAndUpdate(id, { $set: patch }, { new: true });
    return doc ? toList(doc) : null;
  }

  async listByProject(projectId: string, includeArchived: boolean): Promise<TodoList[]> {
    if (!isValidObjectId(projectId)) return [];
    const filter: Record<string, unknown> = { projectId };
    if (!includeArchived) filter['archived'] = false;
    return (await TodoListModel.find(filter).sort({ position: 1, _id: 1 })).map(toList);
  }
}

const ORIGINAL_NAME = 'Kitchen';
/** Until the Admin changes it, winning a kitchen (or a whole home) suggests a kitchen project. */
const ORIGINAL_INTERESTS = ['MODULAR_KITCHEN', 'FULL_HOME_INTERIOR'];

export class MongoTodoMasterRepository implements TodoMasterRepositoryPort, ProjectTypeRepositoryPort {
  async get(typeId: string = DEFAULT_PROJECT_TYPE_ID): Promise<TodoMasterDto> {
    const doc = await TodoMasterModel.findById(typeId).lean();
    if (!doc) return DEFAULT_TODO_MASTER;
    return withDispatchFlag({
      autoCreate: doc.autoCreate,
      ...(doc.otherFilesInDocs !== undefined ? { otherFilesInDocs: doc.otherFilesInDocs } : {}),
      items: doc.items as TodoMasterDto['items'],
    });
  }

  async save(master: TodoMasterDto, typeId: string = DEFAULT_PROJECT_TYPE_ID): Promise<void> {
    // Only an existing type can be saved to (the original always exists).
    if (typeId !== DEFAULT_PROJECT_TYPE_ID && !(await TodoMasterModel.exists({ _id: typeId }))) return;
    await TodoMasterModel.updateOne({ _id: typeId }, { $set: master }, { upsert: true });
  }

  private toType(doc: {
    _id: string;
    name?: string | undefined;
    interestKeys?: string[] | undefined;
    archived?: boolean | undefined;
    items?: unknown[] | undefined;
  }): ProjectTypeDto {
    const original = doc._id === DEFAULT_PROJECT_TYPE_ID;
    return {
      id: doc._id,
      name: doc.name ?? (original ? ORIGINAL_NAME : doc._id),
      interestKeys: doc.interestKeys ?? (original ? ORIGINAL_INTERESTS : []),
      archived: doc.archived ?? false,
      todoCount: (doc.items ?? (original ? DEFAULT_TODO_MASTER.items : [])).length,
    };
  }

  async listTypes(): Promise<ProjectTypeDto[]> {
    const docs = await TodoMasterModel.find().sort({ createdAt: 1 }).lean();
    const types = docs.map((d) => this.toType(d));
    if (!types.some((t) => t.id === DEFAULT_PROJECT_TYPE_ID)) {
      types.unshift(this.toType({ _id: DEFAULT_PROJECT_TYPE_ID }));
    }
    // The original is always first.
    return types.sort((a, b) => Number(b.id === DEFAULT_PROJECT_TYPE_ID) - Number(a.id === DEFAULT_PROJECT_TYPE_ID));
  }

  async findType(typeId: string): Promise<ProjectTypeDto | null> {
    return (await this.listTypes()).find((t) => t.id === typeId) ?? null;
  }

  async createType(input: {
    id: string;
    name: string;
    interestKeys: string[];
    master: TodoMasterDto;
  }): Promise<ProjectTypeDto> {
    const doc = await TodoMasterModel.create({
      _id: input.id,
      name: input.name,
      interestKeys: input.interestKeys,
      archived: false,
      ...input.master,
    });
    return this.toType(doc.toObject());
  }

  async updateType(
    typeId: string,
    patch: { name?: string; interestKeys?: string[]; archived?: boolean },
  ): Promise<ProjectTypeDto | null> {
    if (typeId === DEFAULT_PROJECT_TYPE_ID && !(await TodoMasterModel.exists({ _id: typeId }))) {
      // The original list is built in until first saved: save it so it can be renamed.
      await TodoMasterModel.create({ _id: typeId, ...DEFAULT_TODO_MASTER });
    }
    const doc = await TodoMasterModel.findByIdAndUpdate(typeId, { $set: patch }, { new: true }).lean();
    return doc ? this.toType(doc) : null;
  }
}

export class MongoTodoRepository implements TodoRepositoryPort {
  async create(todo: NewTodo): Promise<Todo> {
    return toTodo(await TodoModel.create({ ...todo, position: Date.now() }));
  }

  async findById(id: string): Promise<Todo | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await TodoModel.findOne({ _id: id, deletedAt: null });
    return doc ? toTodo(doc) : null;
  }

  async update(id: string, patch: TodoPatch): Promise<Todo | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await TodoModel.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: patch },
      { new: true },
    );
    return doc ? toTodo(doc) : null;
  }

  async complete(id: string, byId: string, at: Date): Promise<Todo | null> {
    if (!isValidObjectId(id)) return null;
    // `completedAt: null` in the filter: only the first completion matches, so only it can announce.
    const doc = await TodoModel.findOneAndUpdate(
      { _id: id, deletedAt: null, completedAt: null },
      { $set: { completedAt: at, completedById: byId } },
      { new: true },
    );
    return doc ? toTodo(doc) : null;
  }

  async reopen(id: string): Promise<Todo | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await TodoModel.findOneAndUpdate(
      { _id: id, deletedAt: null, completedAt: { $ne: null } },
      { $set: { completedAt: null, completedById: null } },
      { new: true },
    );
    return doc ? toTodo(doc) : null;
  }

  async softDelete(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const res = await TodoModel.updateOne(
      { _id: id, deletedAt: null },
      { $set: { deletedAt: new Date() } },
    );
    return res.modifiedCount === 1;
  }

  async list(f: TodoListFilter): Promise<Todo[]> {
    if (!isValidObjectId(f.projectId)) return [];
    const filter: Record<string, unknown> = { projectId: f.projectId, deletedAt: null };
    if (f.listId) {
      if (!isValidObjectId(f.listId)) return [];
      filter['listId'] = f.listId;
    }
    if (f.assigneeId) {
      if (!isValidObjectId(f.assigneeId)) return [];
      filter['assigneeIds'] = f.assigneeId;
    }
    applyStatus(filter, f.status);
    return (await TodoModel.find(filter).sort({ listId: 1, position: 1, _id: 1 }).limit(1000)).map(
      toTodo,
    );
  }

  async countsByList(projectId: string): Promise<Map<string, { open: number; done: number }>> {
    const out = new Map<string, { open: number; done: number }>();
    if (!isValidObjectId(projectId)) return out;
    const rows = await TodoModel.aggregate<{
      _id: { listId: Types.ObjectId; done: boolean };
      n: number;
    }>([
      { $match: { projectId: new Types.ObjectId(projectId), deletedAt: null } },
      {
        $group: {
          _id: { listId: '$listId', done: { $ne: ['$completedAt', null] } },
          n: { $sum: 1 },
        },
      },
    ]);
    for (const r of rows) {
      const key = r._id.listId.toString();
      const c = out.get(key) ?? { open: 0, done: 0 };
      if (r._id.done) c.done = r.n;
      else c.open = r.n;
      out.set(key, c);
    }
    return out;
  }

  async listAssigned(userId: string, status: TodoStatusFilter): Promise<Todo[]> {
    if (!isValidObjectId(userId)) return [];
    const filter: Record<string, unknown> = { assigneeIds: userId, deletedAt: null };
    applyStatus(filter, status);
    return (await TodoModel.find(filter).sort({ createdAt: -1 }).limit(MINE_LIMIT)).map(toTodo);
  }

  async listAll(status: TodoStatusFilter): Promise<Todo[]> {
    const filter: Record<string, unknown> = { deletedAt: null };
    applyStatus(filter, status);
    return (await TodoModel.find(filter).sort({ createdAt: -1 }).limit(MINE_LIMIT)).map(toTodo);
  }

  async listReadyDispatch(includeLocked = false): Promise<Todo[]> {
    const docs = await TodoModel.find({
      $or: [{ 'system.dispatch': true }, { 'system.key': 'DISPATCH' }],
      ...(includeLocked ? {} : { 'system.openedAt': { $ne: null } }),
      'system.skippedReason': null,
      completedAt: null,
      deletedAt: null,
    })
      .sort({ dueOn: 1 })
      .limit(400);
    const todos = docs.map(toTodo);
    // A project with a flagged step ignores its built-in one.
    const flagged = new Set(todos.filter((t) => t.system?.dispatch).map((t) => t.projectId));
    return todos.filter((t) => t.system?.dispatch || !flagged.has(t.projectId));
  }

  async listReady(key: string, includeLocked = false): Promise<Todo[]> {
    const docs = await TodoModel.find({
      'system.key': key,
      ...(includeLocked ? {} : { 'system.openedAt': { $ne: null } }),
      'system.skippedReason': null,
      completedAt: null,
      deletedAt: null,
    })
      .sort({ dueOn: 1 })
      .limit(200);
    return docs.map(toTodo);
  }

  async findOverdue(w: OverdueWindow): Promise<Todo[]> {
    const docs = await TodoModel.find({
      deletedAt: null,
      completedAt: null,
      // String dates compare correctly: `2026-11-09` < `2026-11-14`.
      dueOn: { $lt: w.before, $gte: w.after },
    })
      .sort({ dueOn: 1 })
      .limit(w.limit);
    return docs.map(toTodo);
  }

  async adjustCommentCount(id: string, delta: 1 | -1): Promise<void> {
    if (!isValidObjectId(id)) return;
    await TodoModel.updateOne({ _id: id }, { $inc: { commentCount: delta } });
  }
}

function applyStatus(filter: Record<string, unknown>, status: TodoStatusFilter): void {
  if (status === 'open') filter['completedAt'] = null;
  else if (status === 'done') filter['completedAt'] = { $ne: null };
}

export async function countCompletedByUser(
  from: Date,
  to: Date,
): Promise<Array<{ userId: string; done: number }>> {
  const rows = await TodoModel.aggregate<{ _id: unknown; done: number }>([
    {
      $match: {
        deletedAt: null,
        completedAt: { $gte: from, $lt: to },
        completedById: { $ne: null },
      },
    },
    { $group: { _id: '$completedById', done: { $sum: 1 } } },
  ]);
  return rows.map((r) => ({ userId: String(r._id), done: r.done }));
}

export class MongoTodoCommentRepository implements TodoCommentRepositoryPort {
  async create(comment: NewTodoComment): Promise<TodoComment> {
    return toComment(await TodoCommentModel.create(comment));
  }

  async findById(id: string): Promise<TodoComment | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await TodoCommentModel.findOne({ _id: id, deletedAt: null });
    return doc ? toComment(doc) : null;
  }

  async softDelete(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const res = await TodoCommentModel.updateOne(
      { _id: id, deletedAt: null },
      { $set: { deletedAt: new Date() } },
    );
    return res.modifiedCount === 1;
  }

  async listByTodo(todoId: string): Promise<TodoComment[]> {
    if (!isValidObjectId(todoId)) return [];
    return (
      await TodoCommentModel.find({ todoId, deletedAt: null })
        .sort({ createdAt: 1, _id: 1 })
        .limit(500)
    ).map(toComment);
  }
}
