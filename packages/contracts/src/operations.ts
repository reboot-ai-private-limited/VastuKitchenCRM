import { z } from 'zod';
import type { RoleName } from './auth.js';

/**
 * Operations: what happens to a project between design approval and handover. One record per
 * project, made of ordered stages, each with an owner and a FORECAST date. Every forecast change is
 * kept (and alerted); a stage past its forecast and not done is "late".
 */

/* ── vocabulary ───────────────────────────────────────────────────────────── */

export const OPS_STAGES = [
  'FINAL_ESTIMATE',
  'PRODUCTION_LISTS',
  'MATERIAL',
  'FACTORY',
  'PAYMENT',
  'DISPATCH',
  'INSTALLATION',
  'HANDOVER',
] as const;
export const opsStageKeySchema = z.enum(OPS_STAGES);
export type OpsStageKey = z.infer<typeof opsStageKeySchema>;

/** The department that works each stage (an Admin can always act too). */
export const OPS_STAGE_ROLE: Record<OpsStageKey, RoleName> = {
  FINAL_ESTIMATE: 'ESTIMATION',
  PRODUCTION_LISTS: 'PRODUCTION',
  MATERIAL: 'OFFICE',
  FACTORY: 'FACTORY',
  PAYMENT: 'ACCOUNTS',
  DISPATCH: 'DISPATCH',
  INSTALLATION: 'INSTALLATION',
  HANDOVER: 'SALES',
};

export const OPS_STAGE_LABEL: Record<OpsStageKey, string> = {
  FINAL_ESTIMATE: 'Final estimate',
  PRODUCTION_LISTS: 'Production lists',
  MATERIAL: 'Material ready',
  FACTORY: 'Factory',
  PAYMENT: 'Payment',
  DISPATCH: 'Dispatch',
  INSTALLATION: 'Installation',
  HANDOVER: 'Handover',
};

/** Ticked items inside a stage. Production lists carry files; factory steps are ticked in order. */
export const OPS_ITEMS = {
  FINAL_ESTIMATE: ['FINAL_BOQ'],
  PRODUCTION_LISTS: ['CUT_LIST', 'HARDWARE_BOQ', 'APPLIANCES_LIST', 'STONE_LIST'],
  FACTORY: ['PASTING', 'CUTTING', 'EDGE_BINDING', 'BORING', 'PACKING'],
} as const;
export const OPS_ITEM_KEYS = [
  ...OPS_ITEMS.FINAL_ESTIMATE,
  ...OPS_ITEMS.PRODUCTION_LISTS,
  ...OPS_ITEMS.FACTORY,
] as const;
export const opsItemKeySchema = z.enum(OPS_ITEM_KEYS);
export type OpsItemKey = z.infer<typeof opsItemKeySchema>;

export const OPS_ITEM_LABEL: Record<OpsItemKey, string> = {
  FINAL_BOQ: 'Final BOQ / costing',
  CUT_LIST: 'Cut list',
  HARDWARE_BOQ: 'Hardware BOQ',
  APPLIANCES_LIST: 'Appliances list',
  STONE_LIST: 'Stone list',
  PASTING: 'Pasting',
  CUTTING: 'Cutting',
  EDGE_BINDING: 'Edge binding',
  BORING: 'Boring',
  PACKING: 'Packing',
};

/** Lists that must be done before Material can start (purchase needs to know what to buy). */
export const MATERIAL_NEEDS: readonly OpsItemKey[] = ['CUT_LIST', 'HARDWARE_BOQ'];

/** LOCKED: waiting on an earlier stage. ACTIVE: workable now. DONE: finished. */
export const OPS_STAGE_STATUSES = ['LOCKED', 'ACTIVE', 'DONE'] as const;
export const opsStageStatusSchema = z.enum(OPS_STAGE_STATUSES);
export type OpsStageStatus = z.infer<typeof opsStageStatusSchema>;

/** On track / at risk (due within `OPS_AT_RISK_DAYS`) / late (forecast passed, not done). */
export const OPS_HEALTH = ['NONE', 'ON_TRACK', 'AT_RISK', 'LATE', 'DONE'] as const;
export const opsHealthSchema = z.enum(OPS_HEALTH);
export type OpsHealth = z.infer<typeof opsHealthSchema>;
export const OPS_AT_RISK_DAYS = 2;

export const OPS_MEDIA_KINDS = ['IMAGE', 'VIDEO', 'AUDIO', 'FILE'] as const;
export const opsMediaKindSchema = z.enum(OPS_MEDIA_KINDS);
export type OpsMediaKind = z.infer<typeof opsMediaKindSchema>;

export const PAYMENT_MODES = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER'] as const;
export const paymentModeSchema = z.enum(PAYMENT_MODES);
export type PaymentMode = z.infer<typeof paymentModeSchema>;

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const person = z.object({ id: z.string(), name: z.string() });

/* ── read shapes ──────────────────────────────────────────────────────────── */

export const opsMediaInputSchema = z.object({
  kind: opsMediaKindSchema,
  publicId: z.string().min(1).max(300),
  fileName: z.string().trim().min(1).max(200).optional(),
  bytes: z.number().int().positive().optional(),
  durationSec: z.number().nonnegative().optional(),
  /** The storage provider's resource type (audio and video are both `video`). */
  resourceType: z.enum(['image', 'video', 'raw']).optional(),
  format: z.string().max(20).optional(),
});
export type OpsMediaInputDto = z.infer<typeof opsMediaInputSchema>;

export const opsMediaSchema = z.object({
  kind: opsMediaKindSchema,
  publicId: z.string(),
  fileName: z.string().nullable(),
  url: z.string(),
  thumbUrl: z.string().nullable(),
  /** The viewer may remove it (the uploader, that stage's team, or the Admin). */
  canRemove: z.boolean(),
  /** A large picture for a viewer: the photo, or a PDF's first page. Null for other files. */
  previewUrl: z.string().nullable(),
  downloadUrl: z.string(),
  /** File extension (`pdf`, `xlsx`…), for the file-type tile. */
  format: z.string().nullable(),
  durationSec: z.number().nullable(),
});
export type OpsMediaDto = z.infer<typeof opsMediaSchema>;

export const opsItemSchema = z.object({
  key: opsItemKeySchema,
  done: z.boolean(),
  doneAt: z.string().nullable(),
  doneBy: person.nullable(),
  files: z.array(opsMediaSchema),
});
export type OpsItemDto = z.infer<typeof opsItemSchema>;

export const forecastChangeSchema = z.object({
  from: dateOnly.nullable(),
  to: dateOnly,
  reason: z.string().nullable(),
  by: person.nullable(),
  at: z.string(),
});
export type ForecastChangeDto = z.infer<typeof forecastChangeSchema>;

/** One receipt: part or all of what the customer owes, in any mode. */
export const opsPaymentSchema = z.object({
  id: z.string(),
  amount: z.number().int().positive(),
  mode: paymentModeSchema,
  /** The day it was received (`YYYY-MM-DD`). */
  paidOn: dateOnly,
  /** UTR, cheque number, transaction id… */
  reference: z.string().nullable(),
  note: z.string().nullable(),
  by: person.nullable(),
  at: z.string(),
});
export type OpsPaymentDto = z.infer<typeof opsPaymentSchema>;

/** Money on the job, for roles that may see it (null for everyone else). */
export const opsMoneySchema = z.object({
  /** What the customer owes in total (the project's order value); null until set. */
  orderValue: z.number().int().nullable(),
  /** Chargeable extra requirements, on top of the order value. */
  extras: z.number().int(),
  paid: z.number().int(),
  /** Null while the order value is unknown. */
  balance: z.number().int().nullable(),
  payments: z.array(opsPaymentSchema),
  /** Accounts cleared the job for dispatch (a balance may remain, e.g. due at handover). */
  clearedForDispatch: z
    .object({ by: person.nullable(), at: z.string(), note: z.string().nullable() })
    .nullable(),
  /** The viewer may record / remove payments and change the order value. */
  canEdit: z.boolean(),
});
export type OpsMoneyDto = z.infer<typeof opsMoneySchema>;

export const opsStageSchema = z.object({
  key: opsStageKeySchema,
  status: opsStageStatusSchema,
  /** The team lead of this stage's department on the project (gets the alerts). */
  owner: person.nullable(),
  /** Everyone from this stage's department on the project. */
  team: z.array(person.extend({ lead: z.boolean() })),
  forecastOn: dateOnly.nullable(),
  /** How many times the forecast was MOVED (setting it the first time does not count). */
  slips: z.number().int(),
  health: opsHealthSchema,
  startedAt: z.string().nullable(),
  doneAt: z.string().nullable(),
  doneBy: person.nullable(),
  note: z.string().nullable(),
  items: z.array(opsItemSchema),
  /** Oldest first. */
  forecastChanges: z.array(forecastChangeSchema),
  /** What the viewer may do on this stage. */
  canAct: z.boolean(),
});
export type OpsStageDto = z.infer<typeof opsStageSchema>;

export const REQUIREMENT_STATUSES = ['OPEN', 'RESOLVED'] as const;
export const requirementStatusSchema = z.enum(REQUIREMENT_STATUSES);
export type RequirementStatus = z.infer<typeof requirementStatusSchema>;

export const opsRequirementSchema = z.object({
  id: z.string(),
  text: z.string(),
  media: z.array(opsMediaSchema),
  status: requirementStatusSchema,
  raisedBy: person.nullable(),
  raisedAt: z.string(),
  resolvedBy: person.nullable(),
  resolvedAt: z.string().nullable(),
  resolution: z.string().nullable(),
});
export type OpsRequirementDto = z.infer<typeof opsRequirementSchema>;

export const opsProjectSchema = z.object({
  /** Its stages follow the project's locked to-dos: only payments and requirements are worked here. */
  fromTodos: z.boolean(),
  projectId: z.string(),
  projectName: z.string(),
  customer: z.object({ name: z.string() }),
  siteAddress: z.string().nullable(),
  /** The first stage that is not done; null when handed over. */
  currentStage: opsStageKeySchema.nullable(),
  /** Worst health among open stages. */
  health: opsHealthSchema,
  /**
   * Stages the viewer may see. PAYMENT is left out entirely for roles that must not see money
   * (Dispatch, Factory…), so they never learn whether a customer has paid.
   */
  stages: z.array(opsStageSchema),
  requirements: z.array(opsRequirementSchema),
  /** Order value, receipts, balance and clearance. Null for roles that may not see money. */
  money: opsMoneySchema.nullable(),
  startedAt: z.string(),
  startedBy: person.nullable(),
});
export type OpsProjectDto = z.infer<typeof opsProjectSchema>;

/** A row on the board / in "my queue". */
export const opsCardSchema = z.object({
  projectId: z.string(),
  projectName: z.string(),
  customerName: z.string(),
  currentStage: opsStageKeySchema.nullable(),
  owner: person.nullable(),
  forecastOn: dateOnly.nullable(),
  slips: z.number().int(),
  health: opsHealthSchema,
  openRequirements: z.number().int(),
  /** The current stage's item progress, e.g. 3 of 5 factory steps. */
  itemsDone: z.number().int(),
  itemsTotal: z.number().int(),
  /** The viewer owns or works the current stage. */
  mine: z.boolean(),
});
export type OpsCardDto = z.infer<typeof opsCardSchema>;

/* ── requests ─────────────────────────────────────────────────────────────── */

export const opsProjectParamsSchema = z.object({ projectId: z.string().min(1) });
export const opsStageParamsSchema = z.object({
  projectId: z.string().min(1),
  stage: opsStageKeySchema,
});
export const opsItemParamsSchema = z.object({
  projectId: z.string().min(1),
  stage: opsStageKeySchema,
  item: opsItemKeySchema,
});
export const opsRequirementParamsSchema = z.object({
  projectId: z.string().min(1),
  requirementId: z.string().min(1),
});

export const listOpsQuerySchema = z.object({
  /** `mine` = stages I own or my department works; `all` = the board (Admin and leads). */
  view: z.enum(['mine', 'all']).default('mine'),
  stage: opsStageKeySchema.optional(),
  lateOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type ListOpsQueryDto = z.infer<typeof listOpsQuerySchema>;

export const setForecastBodySchema = z.object({
  forecastOn: dateOnly,
  /** Required when MOVING an existing forecast; ignored the first time. */
  reason: z.string().trim().min(3).max(500).optional(),
});
export type SetForecastBodyDto = z.infer<typeof setForecastBodySchema>;

export const setItemBodySchema = z.object({
  done: z.boolean(),
  /** Production lists: the file(s) uploaded with the ticket from `/uploads/sign`. Appended. */
  files: z.array(opsMediaInputSchema).max(10).optional(),
});
export type SetItemBodyDto = z.infer<typeof setItemBodySchema>;

export const completeStageBodySchema = z.object({
  /** PAYMENT ("Clear for dispatch"): required when no payment has been recorded, to say why. */
  note: z.string().trim().max(1000).optional(),
});
export type CompleteStageBodyDto = z.infer<typeof completeStageBodySchema>;

export const raiseRequirementBodySchema = z
  .object({
    text: z.string().trim().max(2000).default(''),
    media: z.array(opsMediaInputSchema).max(20).default([]),
  })
  .refine((v) => v.text.length > 0 || v.media.length > 0, 'Add a note, photo, video or voice note');
export type RaiseRequirementBodyDto = z.infer<typeof raiseRequirementBodySchema>;

export const resolveRequirementBodySchema = z.object({
  resolution: z.string().trim().max(1000).optional(),
});
export type ResolveRequirementBodyDto = z.infer<typeof resolveRequirementBodySchema>;

/* ── payments ─────────────────────────────────────────────────────────────── */

export const recordPaymentBodySchema = z.object({
  amount: z.number().int().positive().max(1_000_000_000),
  mode: paymentModeSchema,
  /** Defaults to today. */
  paidOn: dateOnly.optional(),
  reference: z.string().trim().min(1).max(100).optional(),
  note: z.string().trim().min(1).max(500).optional(),
});
export type RecordPaymentBodyDto = z.infer<typeof recordPaymentBodySchema>;

export const setOrderValueBodySchema = z.object({
  orderValue: z.number().int().min(0).max(10_000_000_000),
});
export type SetOrderValueBodyDto = z.infer<typeof setOrderValueBodySchema>;

/* ── project value history ────────────────────────────────────────────────── */

export const addValueEntryBodySchema = z.object({
  /** Rupees added; negative for a reduction (needs a note). */
  amount: z
    .number()
    .int()
    .min(-10_000_000_000)
    .max(10_000_000_000)
    .refine((n) => n !== 0, 'Enter an amount.'),
  on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  note: z.string().trim().min(1).max(500).optional(),
});
export type AddValueEntryBodyDto = z.infer<typeof addValueEntryBodySchema>;

export const projectValueSchema = z.object({
  startingValue: z.number().int().nullable(),
  entries: z.array(
    z.object({
      id: z.string(),
      amount: z.number().int(),
      on: z.string(),
      note: z.string().nullable(),
      byName: z.string().nullable(),
    }),
  ),
  extras: z.number().int(),
  /** Each charged extra requirement, newest last; removed ones are listed but not counted. */
  charges: z.array(
    z.object({
      todoId: z.string(),
      title: z.string(),
      description: z.string().nullable(),
      amount: z.number().int(),
      on: z.string().nullable(),
      byName: z.string().nullable(),
      removed: z.object({ on: z.string(), byName: z.string().nullable() }).nullable(),
    }),
  ),
  total: z.number().int().nullable(),
  received: z.number().int(),
  due: z.number().int().nullable(),
  canEdit: z.boolean(),
});
export type ProjectValueDto = z.infer<typeof projectValueSchema>;

export const opsPaymentParamsSchema = z.object({
  projectId: z.string().min(1),
  paymentId: z.string().min(1),
});

/** Which uploaded file to remove (its storage id has slashes, so it travels as a query value). */
export const removeFileQuerySchema = z.object({ publicId: z.string().min(1).max(300) });
