import { z } from 'zod';
import { staffRoleSchema, type StaffRole } from './identity.js';

/**
 * The master to-do list: the locked to-dos every project is given. Each project gets its own COPY,
 * so editing the master never changes a project that already has them.
 */

/** Due N days after the project starts, or N days after the to-do opens. */
export const TODO_DUE_FROM = ['START', 'OPEN'] as const;
/** Who gets it when it opens: nobody, the project's people of that department, or one person. */
export const TODO_ASSIGN_MODES = ['NONE', 'TEAM', 'PERSON'] as const;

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
    const issue = (index: number, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index], message });
    if (byKey.size !== master.items.length) issue(0, 'Two to-dos have the same key');
    const reaches = (from: string, target: string, seen = new Set<string>()): boolean =>
      (byKey.get(from)?.waitsFor ?? []).some(
        (k) => k === target || (!seen.has(k) && !!seen.add(k) && reaches(k, target, seen)),
      );
    master.items.forEach((item, index) => {
      if (item.waitsFor.some((k) => !byKey.has(k)))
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
    item('DESIGN_APPROVED', 'Design approved', 'DESIGNER', [], 7, high),
    item('FINAL_BOQ', 'Final BOQ / costing', 'ESTIMATION', ['DESIGN_APPROVED'], 3, file),
    item('CUT_LIST', 'Cut list', 'PRODUCTION', ['FINAL_BOQ'], 2, { ...file, ...high }),
    item('HARDWARE_BOQ', 'Hardware BOQ', 'PRODUCTION', ['FINAL_BOQ'], 2, file),
    item('APPLIANCES_LIST', 'Appliances list', 'PRODUCTION', ['FINAL_BOQ'], 2, file),
    item('STONE_LIST', 'Stone list', 'PRODUCTION', ['FINAL_BOQ'], 2, file),
    item('MATERIAL', 'Material ready', 'OFFICE', ['CUT_LIST', 'HARDWARE_BOQ'], 5, high),
    item('PASTING', 'Pasting', 'FACTORY', [...LISTS, 'MATERIAL'], 2),
    item('CUTTING', 'Cutting', 'FACTORY', ['PASTING'], 2),
    item('EDGE_BINDING', 'Edge binding', 'FACTORY', ['CUTTING'], 1),
    item('BORING', 'Boring', 'FACTORY', ['EDGE_BINDING'], 1),
    item('PACKING', 'Packing', 'FACTORY', ['BORING'], 1),
    item('PAYMENT', 'Payment cleared', 'ACCOUNTS', ['PACKING'], 2, { money: true, paymentPercent: 100, ...high }),
    item('DISPATCH', 'Dispatch', 'DISPATCH', ['PACKING', 'PAYMENT'], 2, high),
    item('INSTALLATION', 'Installation', 'INSTALLATION', ['DISPATCH'], 3, high),
    item('HANDOVER', 'Handover', 'SALES', ['INSTALLATION'], 2, high),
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
  /** Start from this type's list (the original when left out). */
  copyFromId: z.string().min(1).max(40).optional(),
  interestKeys: z.array(z.string().max(40)).max(10).default([]),
});
export type CreateProjectTypeBodyDto = z.infer<typeof createProjectTypeBodySchema>;

export const updateProjectTypeBodySchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    interestKeys: z.array(z.string().max(40)).max(10),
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
