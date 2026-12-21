import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { Measurement, StoredFile, SystemTodo } from '../domain/todo.entity.js';

export interface TodoMasterDoc {
  _id: string;
  /** The project type this list belongs to (the original one has no name saved: it is Kitchen). */
  name?: string;
  interestKeys?: string[];
  archived?: boolean;
  autoCreate: boolean;
  otherFilesInDocs?: boolean;
  items: unknown[];
}

const masterSchema = new Schema<TodoMasterDoc>(
  {
    _id: { type: String },
    name: { type: String },
    interestKeys: { type: [String], default: undefined },
    archived: { type: Boolean },
    autoCreate: { type: Boolean, required: true },
    otherFilesInDocs: { type: Boolean },
    items: { type: [Schema.Types.Mixed], default: [] },
  },
  { timestamps: true, collection: 'todo_master' },
);

export const TodoMasterModel: Model<TodoMasterDoc> =
  (mongoose.models['TodoMaster'] as Model<TodoMasterDoc>) ??
  mongoose.model<TodoMasterDoc>('TodoMaster', masterSchema);

export interface TodoListDoc {
  projectId: Types.ObjectId;
  name: string;
  archived: boolean;
  /** Orders lists in the order they were made (a timestamp: monotonic, and race-free). */
  position: number;
  createdById: Types.ObjectId;
  createdAt: Date;
}

const listSchema = new Schema<TodoListDoc>(
  {
    projectId: { type: Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true },
    archived: { type: Boolean, default: false },
    position: { type: Number, required: true },
    createdById: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

export const TodoListModel: Model<TodoListDoc> =
  (mongoose.models['TodoList'] as Model<TodoListDoc>) ??
  mongoose.model<TodoListDoc>('TodoList', listSchema);

export interface TodoDoc {
  projectId: Types.ObjectId;
  listId: Types.ObjectId;
  title: string;
  notes: string | null;
  images: Array<{
    publicId: string;
    width: number | null;
    height: number | null;
    bytes: number | null;
  }>;
  assigneeIds: Types.ObjectId[];
  notifyOnDoneIds: Types.ObjectId[];
  /** `YYYY-MM-DD` in the business timezone — a string, so it compares correctly and carries no time. */
  dueOn: string | null;
  completedById: Types.ObjectId | null;
  completedAt: Date | null;
  createdById: Types.ObjectId;
  commentCount: number;
  files: StoredFile[];
  system: SystemTodo | null;
  siteRequirement?: boolean;
  extraTeam?: string | null;
  charge?: number | null;
  measurements?: Measurement[];
  position: number;
  deletedAt: Date | null;
  createdAt: Date;
}

const imageSchema = new Schema(
  {
    publicId: { type: String, required: true },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    bytes: { type: Number, default: null },
  },
  { _id: false },
);

const fileSchema = new Schema(
  {
    addedById: { type: String, default: null },
    addedAt: { type: Date, default: null },
    publicId: { type: String, required: true },
    fileName: { type: String, required: true },
    resourceType: { type: String, required: true },
  },
  { _id: false },
);

const measurementSchema = new Schema(
  {
    id: { type: String, required: true },
    title: { type: String, required: true },
    note: { type: String, default: null },
    files: {
      type: [
        new Schema(
          {
            publicId: { type: String, required: true },
            fileName: { type: String, required: true },
            resourceType: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    byId: { type: String, required: true },
    at: { type: Date, required: true },
    final: { type: Boolean, default: false },
    leadEntryId: { type: String, default: null },
  },
  { _id: false, id: false },
);

const systemSchema = new Schema(
  {
    key: { type: String, required: true },
    team: { type: String, required: true },
    waitsFor: { type: [String], default: [] },
    stage: { type: String, default: null },
    boq: { type: Boolean, default: false },
    measurement: { type: Boolean, default: false },
    dispatch: { type: Boolean, default: false },
    autoFrom: { type: String, default: null },
    dueFrom: { type: String, required: true },
    dueDays: { type: Number, default: null },
    assign: { type: String, required: true },
    personId: { type: String, default: null },
    needsFile: { type: Boolean, default: false },
    highImpact: { type: Boolean, default: false },
    money: { type: Boolean, default: false },
    paymentPercent: { type: Number, default: null },
    clearedReason: { type: String, default: null },
    keepInDocs: { type: Boolean, default: true },
    statuses: { type: [String], default: undefined },
    status: { type: String, default: null },
    openedAt: { type: Date, default: null },
    overrideReason: { type: String, default: null },
    skippedReason: { type: String, default: null },
    checkAgain: { type: Boolean, default: false },
  },
  { _id: false },
);

const todoSchema = new Schema<TodoDoc>(
  {
    projectId: { type: Schema.Types.ObjectId, required: true },
    listId: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true, trim: true },
    notes: { type: String, default: null },
    images: { type: [imageSchema], default: [] },
    assigneeIds: { type: [Schema.Types.ObjectId], default: [] },
    notifyOnDoneIds: { type: [Schema.Types.ObjectId], default: [] },
    dueOn: { type: String, default: null },
    completedById: { type: Schema.Types.ObjectId, default: null },
    completedAt: { type: Date, default: null },
    createdById: { type: Schema.Types.ObjectId, required: true },
    commentCount: { type: Number, default: 0, min: 0 },
    files: { type: [fileSchema], default: [] },
    system: { type: systemSchema, default: null },
    siteRequirement: { type: Boolean, default: false },
    extraTeam: { type: String, default: null },
    charge: { type: Number, default: null },
    measurements: { type: [measurementSchema], default: undefined },
    position: { type: Number, required: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
todoSchema.index({ projectId: 1, listId: 1, position: 1 });
// "My assignments".
todoSchema.index({ assigneeIds: 1, completedAt: 1 });
// A project gets each master to-do once, even if two requests add them together.
todoSchema.index(
  { projectId: 1, 'system.key': 1 },
  { unique: true, partialFilterExpression: { 'system.key': { $type: 'string' } } },
);
// The overdue reminder.
todoSchema.index({ dueOn: 1, completedAt: 1 });

export const TodoModel: Model<TodoDoc> =
  (mongoose.models['Todo'] as Model<TodoDoc>) ?? mongoose.model<TodoDoc>('Todo', todoSchema);

export interface TodoCommentDoc {
  todoId: Types.ObjectId;
  projectId: Types.ObjectId;
  authorId: Types.ObjectId;
  text: string | null;
  images: Array<{
    publicId: string;
    width: number | null;
    height: number | null;
    bytes: number | null;
  }>;
  deletedAt: Date | null;
  createdAt: Date;
}

const commentSchema = new Schema<TodoCommentDoc>(
  {
    todoId: { type: Schema.Types.ObjectId, required: true },
    projectId: { type: Schema.Types.ObjectId, required: true },
    authorId: { type: Schema.Types.ObjectId, required: true },
    text: { type: String, default: null },
    images: { type: [imageSchema], default: [] },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
commentSchema.index({ todoId: 1, createdAt: 1 });

export const TodoCommentModel: Model<TodoCommentDoc> =
  (mongoose.models['TodoComment'] as Model<TodoCommentDoc>) ??
  mongoose.model<TodoCommentDoc>('TodoComment', commentSchema);
