import type { StaffRole } from '@vastu/contracts';

export interface StoredImage {
  publicId: string;
  width: number | null;
  height: number | null;
  bytes: number | null;
}

/** A named group of to-dos inside one project ("Site measurements", "Procurement"). */
export interface TodoList {
  id: string;
  projectId: string;
  name: string;
  archived: boolean;
  createdById: string;
  createdAt: Date;
}

export interface StoredFile {
  addedById?: string | null;
  addedAt?: Date | null;
  publicId: string;
  fileName: string;
  resourceType: 'image' | 'raw';
}

export interface Measurement {
  id: string;
  title: string;
  note: string | null;
  files: Array<{ publicId: string; fileName: string; resourceType: 'image' | 'raw' | 'video' }>;
  byId: string;
  at: Date;
  final: boolean;
  /** The lead's measurement it was copied from. */
  leadEntryId: string | null;
}

/** What makes a to-do a locked one from the master list (a copy of the master's settings). */
export interface SystemTodo {
  key: string;
  team: StaffRole;
  waitsFor: string[];
  /** The project's BOQ is kept in this step. */
  boq?: boolean;
  /** Measurements are kept in this step; marking one Final completes it. */
  measurement?: boolean;
  /** The Dispatch step: gate passes and the delivery status follow it. */
  dispatch?: boolean;
  /** Finishes by itself when the BOQ products are ready. */
  autoFrom?: 'BOQ_STOCK' | null;
  /** The stage of the project it belongs to (Design, BOQ, Production …). */
  stage?: string | null;
  dueFrom: 'START' | 'OPEN';
  dueDays: number | null;
  assign: 'NONE' | 'TEAM' | 'LEAD' | 'PERSON';
  personId: string | null;
  needsFile: boolean;
  highImpact: boolean;
  money: boolean;
  paymentPercent?: number | null;
  clearedReason?: string | null;
  keepInDocs?: boolean;
  statuses?: string[];
  status?: string | null;
  /** Null while it is still waiting. */
  openedAt: Date | null;
  overrideReason: string | null;
  skippedReason: string | null;
  checkAgain: boolean;
}

export interface Todo {
  id: string;
  projectId: string;
  listId: string;
  title: string;
  notes: string | null;
  images: StoredImage[];
  /** Who does it. */
  assigneeIds: string[];
  /** Told when it is completed (the creator always is as well). */
  notifyOnDoneIds: string[];
  /** A calendar date `YYYY-MM-DD`, in the business timezone. No time of day. */
  dueOn: string | null;
  completedById: string | null;
  completedAt: Date | null;
  createdById: string;
  commentCount: number;
  files: StoredFile[];
  system: SystemTodo | null;
  siteRequirement?: boolean;
  extraTeam?: string | null;
  charge?: number | null;
  measurements?: Measurement[];
  createdAt: Date;
}

export type NewTodoList = Pick<TodoList, 'projectId' | 'name' | 'createdById'>;
export type NewTodo = Omit<
  Todo,
  | 'id'
  | 'createdAt'
  | 'commentCount'
  | 'completedById'
  | 'completedAt'
  | 'files'
  | 'system'
  | 'siteRequirement'
  | 'measurements'
> & {
  system?: SystemTodo;
  siteRequirement?: boolean;
  extraTeam?: string | null;
  charge?: number | null;
};
export type TodoPatch = Partial<
  Pick<
    Todo,
    | 'title'
    | 'notes'
    | 'images'
    | 'assigneeIds'
    | 'notifyOnDoneIds'
    | 'dueOn'
    | 'listId'
    | 'files'
    | 'system'
    | 'measurements'
  >
>;

export interface TodoComment {
  id: string;
  todoId: string;
  projectId: string;
  authorId: string;
  /** Text, photos, or both. */
  text: string | null;
  images: StoredImage[];
  createdAt: Date;
}
export type NewTodoComment = Omit<TodoComment, 'id' | 'createdAt'>;

export type TodoStatusFilter = 'open' | 'done' | 'all';

export interface TodoListFilter {
  projectId: string;
  listId?: string | undefined;
  status: TodoStatusFilter;
  assigneeId?: string | undefined;
}

/** Open to-dos whose due date fell in `[after, before)` (both `YYYY-MM-DD`). Oldest first. */
export interface OverdueWindow {
  before: string;
  after: string;
  limit: number;
}
