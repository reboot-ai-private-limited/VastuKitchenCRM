import { z } from 'zod';
import { stateCodeSchema } from './states.js';

/**
 * Salary structure (ADR-0013): templates of components, each employee's dated CTC revisions, and
 * previews. Shapes mirror apps/api/src/modules/hr/engine/types.ts (a contract test keeps them in
 * step). Formulas and amounts are RUPEES; computed amounts come back in PAISE.
 */

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');
const objectId = z.string().regex(/^[a-f0-9]{24}$/);

export const COMPONENT_KINDS = ['EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION'] as const;
export const STATUTORY_HANDLERS = [
  'EPF',
  'EPF_EMPLOYER',
  'ESI',
  'ESI_EMPLOYER',
  'PTAX',
  'LWF',
  'LWF_EMPLOYER',
] as const;
/** Round a part to the nearest ₹1 (default), ₹5, ₹10 or ₹100, or keep paise (0.01). */
export const ROUND_TO = [1, 5, 10, 100, 0.01] as const;
export const ROUNDINGS = ['NEAREST_RUPEE', 'UP_RUPEE', 'DOWN_RUPEE', 'PAISE'] as const;

const code = z
  .string()
  .regex(
    /^[A-Z][A-Z0-9_]{0,23}$/,
    'Capital letters, digits and _, starting with a letter (up to 24)',
  );

export const componentCalcSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('FIXED'),
    amount: z.number().finite().min(0).max(1_00_00_000),
    per: z.enum(['MONTH', 'YEAR']),
  }),
  z.object({
    type: z.literal('PERCENT_OF'),
    percent: z.number().finite().min(0).max(1000),
    of: z.array(z.string().min(1).max(24)).min(1).max(10),
  }),
  z.object({ type: z.literal('FORMULA'), expr: z.string().trim().min(1).max(500) }),
  z.object({ type: z.literal('BALANCE') }),
  z.object({
    type: z.literal('STATUTORY'),
    handler: z.enum(STATUTORY_HANDLERS),
    base: z.array(z.string().min(1).max(24)).max(10).optional(),
  }),
]);
export type ComponentCalcDto = z.infer<typeof componentCalcSchema>;

export const salaryComponentSchema = z.object({
  code,
  name: z.string().trim().min(1).max(60),
  kind: z.enum(COMPONENT_KINDS),
  calc: componentCalcSchema,
  inCtc: z.boolean().optional(),
  countsAsWages: z.boolean().optional(),
  prorated: z.boolean().optional(),
  condition: z.string().trim().max(500).optional(),
  rounding: z.enum(ROUNDINGS).optional(),
  /** Nearest step to round to; wins over `rounding` when set. */
  roundTo: z.union([z.literal(1), z.literal(5), z.literal(10), z.literal(100), z.literal(0.01)]).optional(),
});
export type SalaryComponentDto = z.infer<typeof salaryComponentSchema>;

export const salaryTemplateSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  components: z.array(salaryComponentSchema),
  active: z.boolean(),
  /** A structure made for one person (their id) while onboarding or editing their salary; hidden from the company's templates. */
  personalFor: z.string().nullable().default(null),
  /** People whose current salary uses this template. */
  employeeCount: z.number().int(),
  updatedAt: z.string(),
  updatedByName: z.string().nullable(),
});
export type SalaryTemplateDto = z.infer<typeof salaryTemplateSchema>;

export const saveSalaryTemplateBodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).nullable().default(null),
  components: z.array(salaryComponentSchema).min(1).max(40),
  active: z.boolean().default(true),
  personalFor: z.string().nullable().default(null),
});
export type SaveSalaryTemplateBodyDto = z.input<typeof saveSalaryTemplateBodySchema>;

export const salaryTemplateParamsSchema = z.object({ id: objectId });

export const salaryPresetSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  components: z.array(salaryComponentSchema),
});
export type SalaryPresetDto = z.infer<typeof salaryPresetSchema>;

// ---- computing ----

export const computedLineSchema = z.object({
  code: z.string(),
  name: z.string(),
  kind: z.enum(COMPONENT_KINDS),
  inCtc: z.boolean(),
  monthly: z.number().int(),
  annual: z.number().int(),
  explain: z.string(),
  /** Changed for this person only. */
  overridden: z.boolean().default(false),
});
export type ComputedLineDto = z.infer<typeof computedLineSchema>;

const totals = z.object({
  ctc: z.number().int(),
  gross: z.number().int(),
  deductions: z.number().int(),
  employer: z.number().int(),
  net: z.number().int(),
});

export const salaryBreakdownSchema = z.object({
  lines: z.array(computedLineSchema),
  monthly: totals.extend({ wages: z.number().int() }),
  annual: totals,
  warnings: z.array(z.object({ code: z.string(), message: z.string() })),
});
export type SalaryBreakdownDto = z.infer<typeof salaryBreakdownSchema>;

/** Per person: a component's rule replaced, by code. */
export const salaryOverridesSchema = z.record(code, componentCalcSchema);
export type SalaryOverridesDto = z.infer<typeof salaryOverridesSchema>;

export const salaryPreviewBodySchema = z
  .object({
    /** Either a saved template or components being edited. */
    templateId: objectId.optional(),
    components: z.array(salaryComponentSchema).min(1).max(40).optional(),
    ctcAnnual: z.number().finite().min(0).max(100_00_00_000),
    /** Statutory values in force on this date; default today. */
    on: ymd.optional(),
    state: stateCodeSchema.optional(),
    overrides: salaryOverridesSchema.optional(),
  })
  .refine((b) => !!b.templateId !== !!b.components, {
    message: 'Send a templateId or components, not both',
  });
export type SalaryPreviewBodyDto = z.infer<typeof salaryPreviewBodySchema>;

// ---- employee salary ----

export const salaryRevisionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  effectiveFrom: ymd,
  templateId: z.string(),
  templateName: z.string(),
  ctcAnnual: z.number(),
  overrides: salaryOverridesSchema,
  breakdown: salaryBreakdownSchema,
  note: z.string().nullable(),
  createdAt: z.string(),
  createdByName: z.string().nullable(),
});
export type SalaryRevisionDto = z.infer<typeof salaryRevisionSchema>;

export const employeeSalarySchema = z.object({
  userId: z.string(),
  /** In force today; null when none set yet (or only future ones). */
  current: salaryRevisionSchema.nullable(),
  /** Newest date first, including upcoming ones. */
  revisions: z.array(salaryRevisionSchema),
});
export type EmployeeSalaryDto = z.infer<typeof employeeSalarySchema>;

export const setEmployeeSalaryBodySchema = z.object({
  effectiveFrom: ymd,
  templateId: objectId,
  ctcAnnual: z.number().finite().min(0).max(100_00_00_000),
  overrides: salaryOverridesSchema.default({}),
  note: z.string().trim().max(300).nullable().default(null),
});
export type SetEmployeeSalaryBodyDto = z.input<typeof setEmployeeSalaryBodySchema>;

export const salaryRevisionParamsSchema = z.object({ userId: objectId, revisionId: objectId });

// ---- re-apply ----

export const reapplyBodySchema = z.object({
  effectiveFrom: ymd,
  /** Leave out for everyone on the template. */
  userIds: z.array(objectId).max(500).optional(),
});
export type ReapplyBodyDto = z.infer<typeof reapplyBodySchema>;

export const reapplyRowSchema = z.object({
  userId: z.string(),
  name: z.string(),
  ctcAnnual: z.number(),
  before: totals,
  after: totals.nullable(),
  /** Why it cannot be re-applied (e.g. the structure no longer fits the CTC). */
  problem: z.string().nullable(),
  changed: z.boolean(),
});
export type ReapplyRowDto = z.infer<typeof reapplyRowSchema>;

export const reapplyResultSchema = z.object({
  effectiveFrom: ymd,
  rows: z.array(reapplyRowSchema),
  /** Set by the real run (not the preview). */
  applied: z.number().int().nullable(),
});
export type ReapplyResultDto = z.infer<typeof reapplyResultSchema>;
