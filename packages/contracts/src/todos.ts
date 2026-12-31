import { z } from 'zod';
import { staffRoleSchema } from './identity.js';
import {
  MAX_IMAGES_PER_COMMENT,
  MAX_IMAGES_PER_POST,
  imageInputSchema,
  imageSchema,
} from './uploads.js';

const person = z.object({ id: z.string(), name: z.string() });

export const MAX_TODO_IMAGES = 10;

/** A calendar date, `YYYY-MM-DD`, with no time or timezone: "due on the 14th". */
export const todoDueSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the form YYYY-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  }, 'Not a real date');

/** Where a to-do sits in "My assignments". */
export const TODO_BUCKETS = ['OVERDUE', 'TODAY', 'UPCOMING', 'NO_DATE'] as const;
export const todoBucketSchema = z.enum(TODO_BUCKETS);
export type TodoBucket = z.infer<typeof todoBucketSchema>;

/* ── lists ────────────────────────────────────────────────────────────────── */

export const todoListSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  archived: z.boolean(),
  /** "3/8 completed" is `doneCount` of `openCount + doneCount`. */
  openCount: z.number().int(),
  doneCount: z.number().int(),
  createdAt: z.string(),
});
export type TodoListDto = z.infer<typeof todoListSchema>;

export const createTodoListBodySchema = z.object({ name: z.string().trim().min(1).max(120) });
export type CreateTodoListBodyDto = z.infer<typeof createTodoListBodySchema>;

export const updateTodoListBodySchema = z
  .object({ name: z.string().trim().min(1).max(120), archived: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateTodoListBodyDto = z.infer<typeof updateTodoListBodySchema>;

export const listTodoListsQuerySchema = z.object({
  /** `true` also returns archived lists. */
  archived: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const todoFileInputSchema = z.object({
  publicId: z.string().min(1).max(300),
  fileName: z.string().trim().min(1).max(200),
  resourceType: z.enum(['image', 'raw']),
});
export const todoFileSchema = todoFileInputSchema.extend({
  url: z.string(),
  /** Null on files carried over from Production. */
  addedBy: z.string().nullable(),
  addedAt: z.string().nullable(),
});

/* ── measurements ─────────────────────────────────────────────────────────── */

export const MAX_MEASUREMENTS = 30;

export const measurementFileInputSchema = z.object({
  publicId: z.string().min(1).max(300),
  fileName: z.string().trim().min(1).max(200),
  resourceType: z.enum(['image', 'raw']),
});

/** One measurement on the Measurement to-do. Preliminary until it is the Final one. */
export const measurementSchema = z.object({
  id: z.string(),
  title: z.string(),
  note: z.string().nullable(),
  files: z.array(
    z.object({
      publicId: z.string(),
      fileName: z.string(),
      resourceType: z.enum(['image', 'raw', 'video']),
      url: z.string(),
    }),
  ),
  by: person,
  at: z.string(),
  final: z.boolean(),
  /** Set when it was copied from a measurement taken on the lead. */
  leadEntryId: z.string().nullable(),
});
export type MeasurementDto = z.infer<typeof measurementSchema>;

/** A new measurement, or (`leadEntryId`) a copy of one taken while this was still a lead. */
export const addMeasurementBodySchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    note: z.string().trim().max(2000).optional(),
    files: z.array(measurementFileInputSchema).max(20).default([]),
    leadEntryId: z.string().min(1).max(40).optional(),
  })
  .refine((v) => !!v.leadEntryId || !!v.note || v.files.length > 0, {
    message: 'Add a note or at least one file',
    path: ['note'],
  });
export type AddMeasurementBodyDto = z.infer<typeof addMeasurementBodySchema>;

export const setMeasurementFinalBodySchema = z.object({ final: z.boolean() });
export type SetMeasurementFinalBodyDto = z.infer<typeof setMeasurementFinalBodySchema>;

export const leadMeasurementSchema = z.object({
  id: z.string(),
  note: z.string().nullable(),
  by: z.string(),
  at: z.string(),
  files: z.array(z.object({ fileName: z.string(), url: z.string() })),
});
export type LeadMeasurementDto = z.infer<typeof leadMeasurementSchema>;

/** Present only on a locked to-do that came from the master list. */
export const todoStatusBodySchema = z.object({ status: z.string().trim().min(1).max(40) });
export type TodoStatusBodyDto = z.infer<typeof todoStatusBodySchema>;

export const todoSystemSchema = z.object({
  statuses: z.array(z.string()).optional(),
  status: z.string().nullable().optional(),
  canChangeStatus: z.boolean().optional(),
  team: z.string(),
  /** The project's BOQ is kept in this step. */
  boq: z.boolean().optional(),
  /** Measurements are kept in this step; marking one Final completes it. */
  measurement: z.boolean().optional(),
  canAddMeasurement: z.boolean().optional(),
  canMarkFinal: z.boolean().optional(),
  /** The Dispatch step: gate passes are made and listed here. */
  orderStatus: z.boolean().optional(),
  gatePass: z.boolean().optional(),
  /** The Handover to-do: the Google review is shared and confirmed here first. */
  handover: z.boolean().optional(),
  /** The stage of the project this step belongs to. */
  stage: z.string().nullish(),
  highImpact: z.boolean(),
  needsFile: z.boolean(),
  /** A payment to-do and the share of the order value that completes it; null otherwise. */
  paymentPercent: z.number().int().nullable(),
  /** Accounts cleared it with a balance still due. */
  clearedReason: z.string().nullable(),
  /** Waiting on other to-dos: cannot be completed yet. */
  locked: z.boolean(),
  /** What it is still waiting for, by title. */
  prerequisiteIds: z.array(z.string()).optional(),
  waitingFor: z.array(z.string()),
  /** "Not needed", with the reason. */
  skippedReason: z.string().nullable(),
  /** Started by an Admin before what it waits for was done. */
  overrideReason: z.string().nullable(),
  /** Something it depends on was reopened. */
  checkAgain: z.boolean(),
  /** A to-do it waits for is now due on or after this one. */
  dateAtRisk: z.boolean(),
  /** The viewer may use "Start anyway" / "Not needed" (the Admin, or the team lead of its team). */
  canOverride: z.boolean(),
  /** The "Design approved" step: ticking it approves the project's design and opens production. */
  approvesDesign: z.boolean().optional(),
});

export const todoOverrideBodySchema = z.object({ reason: z.string().trim().min(3).max(500) });
export type TodoOverrideBodyDto = z.infer<typeof todoOverrideBodySchema>;

/* ── to-dos ───────────────────────────────────────────────────────────────── */

export const todoSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  listId: z.string(),
  title: z.string(),
  notes: z.string().nullable(),
  images: z.array(imageSchema),
  /** Who does it. */
  assignees: z.array(person),
  /** Who is told when it is completed (the creator always is, too). */
  notifyOnDone: z.array(person),
  dueOn: todoDueSchema.nullable(),
  /** Open and past its due date (the business day, not UTC). */
  isOverdue: z.boolean(),
  completed: z.object({ by: person, at: z.string() }).nullable(),
  createdBy: person.nullable(),
  commentCount: z.number().int(),
  files: z.array(todoFileSchema),
  /** Only on the Measurement to-do. */
  measurements: z.array(measurementSchema).optional(),
  /** Something more the site needs: handover waits for all of them. */
  siteRequirement: z.boolean(),
  /** Extra requirement: the department doing it, and what the customer pays for it. */
  extraTeam: z.string().nullable(),
  /** Null when free, and for people who may not see money. */
  charge: z.number().int().nullable(),
  system: todoSystemSchema.nullable(),
  /** The creator or an Admin; never a locked to-do from the master list. */
  canDelete: z.boolean(),
  createdAt: z.string(),
});
export type TodoDto = z.infer<typeof todoSchema>;

export const createTodoBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  notes: z.string().trim().min(1).max(5000).optional(),
  images: z.array(imageInputSchema).max(MAX_TODO_IMAGES).default([]),
  /** Project members, or an Admin. */
  assigneeIds: z.array(z.string().min(1)).max(20).default([]),
  notifyOnDoneIds: z.array(z.string().min(1)).max(20).default([]),
  dueOn: todoDueSchema.optional(),
  siteRequirement: z.boolean().optional(),
  team: staffRoleSchema.optional(),
  /** Rupees added to the order value; only for people who may record payments. */
  charge: z.number().int().min(1).max(100_000_000).optional(),
});
export type CreateTodoBodyDto = z.infer<typeof createTodoBodySchema>;

/** `null` clears an optional field; omit a key to leave it alone. `listId` moves it to another list of the same project. */
export const updateTodoBodySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    notes: z.string().trim().min(1).max(5000).nullable(),
    images: z.array(imageInputSchema).max(MAX_TODO_IMAGES),
    assigneeIds: z.array(z.string().min(1)).max(20),
    notifyOnDoneIds: z.array(z.string().min(1)).max(20),
    dueOn: todoDueSchema.nullable(),
    listId: z.string().min(1),
    files: z.array(todoFileInputSchema).max(30),
    /** Required to move the due date of a to-do from the master list. */
    dueReason: z.string().trim().min(3).max(500),
    /** Ignored: an upload never completes a to-do any more. Still accepted from older apps. */
    markDone: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateTodoBodyDto = z.infer<typeof updateTodoBodySchema>;

export const listTodosQuerySchema = z.object({
  status: z.enum(['open', 'done', 'all']).default('open'),
  listId: z.string().min(1).optional(),
  /** `me` or a user id. */
  assignee: z.string().min(1).optional(),
});
export type ListTodosQueryDto = z.infer<typeof listTodosQuerySchema>;

export const todoProjectParamsSchema = z.object({ projectId: z.string().min(1) });
export const todoListParamsSchema = z.object({ listId: z.string().min(1) });
export const todoIdParamsSchema = z.object({ todoId: z.string().min(1) });
export const todoCommentParamsSchema = todoIdParamsSchema.extend({ commentId: z.string().min(1) });
export const measurementParamsSchema = todoIdParamsSchema.extend({ measurementId: z.string().min(1) });

/* ── comments ─────────────────────────────────────────────────────────────── */

export const todoCommentSchema = z.object({
  id: z.string(),
  todoId: z.string(),
  author: person,
  text: z.string().nullable(),
  images: z.array(imageSchema),
  createdAt: z.string(),
  canDelete: z.boolean(),
});
export type TodoCommentDto = z.infer<typeof todoCommentSchema>;

export const createTodoCommentBodySchema = z
  .object({
    text: z.string().trim().min(1).max(2000).optional(),
    images: z.array(imageInputSchema).max(MAX_IMAGES_PER_COMMENT).optional(),
  })
  .refine((v) => v.text !== undefined || (v.images?.length ?? 0) > 0, {
    message: 'Write something or add a photo',
    path: ['text'],
  });
export type CreateTodoCommentBodyDto = z.infer<typeof createTodoCommentBodySchema>;

/** Someone who can be added to the project by giving them this to-do. */
export const todoCandidateSchema = z.object({ id: z.string(), name: z.string() });
export type TodoCandidateDto = z.infer<typeof todoCandidateSchema>;

/* ── my assignments ───────────────────────────────────────────────────────── */

export const myTodoSchema = todoSchema.extend({
  project: person,
  listName: z.string(),
  bucket: todoBucketSchema,
});
export type MyTodoDto = z.infer<typeof myTodoSchema>;

export const myTodosQuerySchema = z.object({
  status: z.enum(['open', 'done', 'all']).default('open'),
  /** `all`: every to-do on every project. Only an Admin gets it; for anyone else it means `mine`. */
  scope: z.enum(['mine', 'all']).default('mine'),
});
export type MyTodosQueryDto = z.infer<typeof myTodosQuerySchema>;

/** Re-exported so apps can size the image picker from one place. */
export { MAX_IMAGES_PER_POST };
