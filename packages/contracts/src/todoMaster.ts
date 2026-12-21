import { z } from 'zod';
import { staffRoleSchema, type StaffRole } from './identity.js';

/**
 * The master to-do list: the locked to-dos every project is given. Each project gets its own COPY,
 * so editing the master never changes a project that already has them.
 */

/** Due N days after the project starts, or N days after the to-do opens. */
export const TODO_DUE_FROM = ['START', 'OPEN'] as const;
/** Who gets it when it opens: nobody, the project's people of that department, their lead, or one person. */
export const TODO_ASSIGN_MODES = ['NONE', 'TEAM', 'LEAD', 'PERSON'] as const;

export const masterTodoSchema = z.object({
  key: z.string().regex(/^[A-Z0-9_]{1,40}$/),
  title: z.string().trim().min(1).max(200),
  team: staffRoleSchema,
  /** Keys of the to-dos that must be done before this one opens. */
  waitsFor: z.array(z.string()).max(30),
  dueFrom: z.enum(TODO_DUE_FROM),
  /** Null: no due date. */
  dueDays: z.number().int().min(0).max(365).nullable(),
  assign: z.enum(TODO_ASSIGN_MODES),
  personId: z.string().nullable(),
  needsFile: z.boolean(),
  highImpact: z.boolean(),
  /** About payment: shown only to people who may see payments. */
  money: z.boolean(),
  /** Payment to-dos: done once this share of the order value is received (all of it if unset). */
  paymentPercent: z.number().int().min(1).max(100).nullable().optional(),
  /** Its files also appear under Docs → To-dos (on unless switched off). */
  keepInDocs: z.boolean().optional(),
  /** Retired: nothing finishes by itself any more. Old saved lists may still carry it; it is ignored. */
  autoFrom: z.enum(['BOQ_STOCK']).optional(),
  /** The project's BOQ lines are kept in this step; it cannot be ticked with none, and ticking it locks them. */
  boq: z.boolean().optional(),
  /** Measurements are kept in this step: marking one of them Final is what completes it. */
  measurement: z.boolean().optional(),
  /** This is the Dispatch step: gate passes and the delivery status follow it. At most one per list. */
  dispatch: z.boolean().optional(),
  /** The stage of the project this step belongs to (Design, BOQ, Production …): groups cards and shows progress. */
  stage: z.string().trim().min(1).max(40).optional(),
  /** Waits for EVERY step of these stages, as well as `waitsFor`. Turned into step keys when a project is given its list. */
  waitsForStages: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  /** Steps shown on the to-do: the first is where it starts, choosing the last marks it done. */
  statuses: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
});
export type MasterTodoDto = z.infer<typeof masterTodoSchema>;

export const DEFAULT_DESIGN_STATUSES = [
  'Ready for design',
  'In design',
  'Shared with customer',
  'Changes requested',
  'Approved',
];
/** A to-do's steps; the design to-do has the usual ones until the Admin changes them. */
export const statusesFor = (key: string, statuses?: string[] | null): string[] =>
  statuses ?? (key === 'DESIGN_APPROVED' ? DEFAULT_DESIGN_STATUSES : []);

/**
 * What each step waits for once "waits for a whole stage" is spelled out as step keys. A step never
 * waits for itself, so "Packing waits for Production" leaves Packing out of its own stage's list.
 */
export function expandWaits(
  items: readonly Pick<MasterTodoDto, 'key' | 'waitsFor' | 'stage' | 'waitsForStages'>[],
): Map<string, string[]> {
  return new Map(
    items.map((i) => {
      const fromStages = items
        .filter((o) => o.key !== i.key && o.stage !== undefined && (i.waitsForStages ?? []).includes(o.stage))
        .map((o) => o.key);
      return [i.key, [...new Set([...i.waitsFor, ...fromStages])]] as const;
    }),
  );
}

export const todoMasterSchema = z
  .object({
    /** Add these to every new project. */
    autoCreate: z.boolean(),
    /** The same for every to-do that is not from this list (on unless switched off). */
    otherFilesInDocs: z.boolean().optional(),
    items: z.array(masterTodoSchema).max(60),
  })
  .superRefine((master, ctx) => {
    const byKey = new Map(master.items.map((i) => [i.key, i]));
    const stages = new Set(master.items.flatMap((i) => (i.stage ? [i.stage] : [])));
    const expanded = expandWaits(master.items);
    const issue = (index: number, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index], message });
    if (byKey.size !== master.items.length) issue(0, 'Two to-dos have the same key');
    if (master.items.filter((i) => i.dispatch).length > 1) issue(0, 'Only one to-do can be the Dispatch step');
    const reaches = (from: string, target: string, seen = new Set<string>()): boolean =>
      (expanded.get(from) ?? []).some(
        (k) => k === target || (!seen.has(k) && !!seen.add(k) && reaches(k, target, seen)),
      );
    master.items.forEach((item, index) => {
      const missingStage = (item.waitsForStages ?? []).find((s) => !stages.has(s));
      if (missingStage) issue(index, `"${item.title}" waits for the stage "${missingStage}", which no step has`);
      else if (item.waitsFor.some((k) => !byKey.has(k)))
        issue(index, `"${item.title}" waits for a to-do that is not in the list`);
      else if (reaches(item.key, item.key))
        issue(index, `"${item.title}" ends up waiting for itself`);
      if (item.assign === 'PERSON' && !item.personId)
        issue(index, `Choose the person for "${item.title}"`);
    });
  });
export type TodoMasterDto = z.infer<typeof todoMasterSchema>;

const item = (
  key: string,
  title: string,
  team: StaffRole,
  waitsFor: string[],
  dueDays: number,
  extra: Partial<MasterTodoDto> = {},
): MasterTodoDto => ({
  key,
  title,
  team,
  waitsFor,
  dueFrom: 'OPEN',
  dueDays,
  assign: 'TEAM',
  personId: null,
  needsFile: false,
  highImpact: false,
  money: false,
  ...extra,
});

const LISTS = ['CUT_LIST', 'HARDWARE_BOQ', 'APPLIANCES_LIST', 'STONE_LIST'];
const file = { needsFile: true };
const high = { highImpact: true };

export const DEFAULT_TODO_MASTER: TodoMasterDto = {
  autoCreate: false,
  items: [
    item('MEASUREMENT', 'Measurement', 'MEASUREMENT', [], 2, { ...high, measurement: true, stage: 'Design' }),
    item('DESIGN_APPROVED', 'Design approved', 'DESIGNER', ['MEASUREMENT'], 7, { ...high, stage: 'Design' }),
    item('FINAL_BOQ', 'Final BOQ / costing', 'ESTIMATION', ['DESIGN_APPROVED'], 3, { boq: true, stage: 'BOQ' }),
    item('CUT_LIST', 'Cut list', 'PRODUCTION', ['FINAL_BOQ'], 2, { ...file, ...high, stage: 'BOQ' }),
    item('HARDWARE_BOQ', 'Hardware BOQ', 'PRODUCTION', ['FINAL_BOQ'], 2, { ...file, stage: 'BOQ' }),
    item('APPLIANCES_LIST', 'Appliances list', 'PRODUCTION', ['FINAL_BOQ'], 2, { ...file, stage: 'BOQ' }),
    item('STONE_LIST', 'Stone list', 'PRODUCTION', ['FINAL_BOQ'], 2, { ...file, stage: 'BOQ' }),
    item('MATERIAL', 'Material ready', 'OFFICE', ['CUT_LIST', 'HARDWARE_BOQ'], 5, { ...high, stage: 'Production' }),
    item('PASTING', 'Pasting', 'FACTORY', [...LISTS, 'MATERIAL'], 2, { stage: 'Production' }),
    item('CUTTING', 'Cutting', 'FACTORY', ['PASTING'], 2, { stage: 'Production' }),
    item('EDGE_BINDING', 'Edge binding', 'FACTORY', ['CUTTING'], 1, { stage: 'Production' }),
    // After edge binding these two are done side by side, by different people.
    item('BORING', 'Drilling', 'FACTORY', ['EDGE_BINDING'], 1, { stage: 'Production' }),
    item('CLEANING', 'Clean', 'FACTORY', ['EDGE_BINDING'], 1, { stage: 'Production' }),
    item('PACKING', 'Packing', 'FACTORY', ['BORING', 'CLEANING'], 1, { stage: 'Production' }),
    item('PAYMENT', 'Payment cleared', 'ACCOUNTS', ['PACKING'], 2, { money: true, paymentPercent: 100, ...high, stage: 'Dispatch' }),
    item('DISPATCH', 'Dispatch', 'DISPATCH', ['PACKING', 'PAYMENT'], 2, { ...high, dispatch: true, stage: 'Dispatch' }),
    item('INSTALLATION', 'Installation', 'INSTALLATION', ['DISPATCH'], 3, { ...high, stage: 'Installation' }),
    item('HANDOVER', 'Handover', 'SALES', ['INSTALLATION'], 2, { ...high, stage: 'Installation' }),
  ],
};

/* ── project types: one master list each ─────────────────────────────────── */

/** The original master list is the first type (a kitchen); its id stays `default`. */
export const DEFAULT_PROJECT_TYPE_ID = 'default';

export const projectTypeSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Lead interests that suggest opening this kind of project (`LEAD_PRODUCTS_OF_INTEREST`). */
  interestKeys: z.array(z.string()),
  archived: z.boolean(),
  /** How many to-dos its list has. */
  todoCount: z.number().int(),
});
export type ProjectTypeDto = z.infer<typeof projectTypeSchema>;

export const createProjectTypeBodySchema = z.object({
  name: z.string().trim().min(1).max(60),
  /** Copy this type's list. Left out, the new type starts empty: no to-dos until the Admin adds them. */
  copyFromId: z.string().min(1).max(40).optional(),
  interestKeys: z.array(z.string().max(40)).max(40).default([]),
});
export type CreateProjectTypeBodyDto = z.infer<typeof createProjectTypeBodySchema>;

export const updateProjectTypeBodySchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    interestKeys: z.array(z.string().max(40)).max(40),
    archived: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateProjectTypeBodyDto = z.infer<typeof updateProjectTypeBodySchema>;

export const projectTypeParamsSchema = z.object({ typeId: z.string().min(1).max(40) });
export const masterQuerySchema = z.object({ typeId: z.string().min(1).max(40).default(DEFAULT_PROJECT_TYPE_ID) });

/** The projects to offer when a lead is won: one per live type that one of the interests points at. */
export const suggestProjectTypes = (
  interests: readonly string[],
  types: readonly Pick<ProjectTypeDto, 'id' | 'name' | 'interestKeys' | 'archived'>[],
): { projectTypeId: string; name: string }[] =>
  types
    .filter((t) => !t.archived && t.interestKeys.some((k) => interests.includes(k)))
    .map((t) => ({ projectTypeId: t.id, name: t.name }));

/**
 * A list saved before the Dispatch flag existed: its built-in Dispatch to-do is the Dispatch step,
 * so the editor shows it ticked. Lists that already flag a step are left as they are.
 */
export function withDispatchFlag(master: TodoMasterDto): TodoMasterDto {
  if (master.items.some((i) => i.dispatch) || !master.items.some((i) => i.key === 'DISPATCH')) return master;
  return { ...master, items: master.items.map((i) => (i.key === 'DISPATCH' ? { ...i, dispatch: true } : i)) };
}
