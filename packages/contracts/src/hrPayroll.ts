import { z } from 'zod';

/** Payroll runs and payslips (ADR-0013, Phase 4). Money is integer PAISE. */

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'A month as YYYY-MM');
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');

export const PAYROLL_STATUSES = ['DRAFT', 'FINALIZED', 'PAID'] as const;
export const PAYSLIP_BASES = ['STRUCTURE', 'FIXED', 'DAILY', 'MONTHLY_FLAT'] as const;
export const ADJUSTMENT_KINDS = ['EARNING', 'DEDUCTION'] as const;

const totals = z.object({ gross: z.number().int(), deductions: z.number().int(), employer: z.number().int(), net: z.number().int() });

export const payslipLineSchema = z.object({
  code: z.string(),
  name: z.string(),
  kind: z.enum(['EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION']),
  full: z.number().int(),
  amount: z.number().int(),
  explain: z.string(),
});

export const payslipAdjustmentSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(ADJUSTMENT_KINDS),
  amount: z.number().int(),
  note: z.string().nullable(),
  /** Added by payroll itself (arrears, leave paid out), not by hand. */
  auto: z.boolean(),
  byName: z.string().nullable(),
});
export type PayslipAdjustmentDto = z.infer<typeof payslipAdjustmentSchema>;

export const payslipSchema = z.object({
  id: z.string(),
  runId: z.string(),
  month,
  status: z.enum(PAYROLL_STATUSES),
  userId: z.string(),
  name: z.string(),
  designation: z.string().nullable(),
  employeeCode: z.string().nullable(),
  employmentType: z.string(),
  basis: z.enum(PAYSLIP_BASES),
  templateName: z.string().nullable(),
  ctcAnnual: z.number().nullable(),
  days: z.object({
    days: z.number(),
    workingDays: z.number(),
    present: z.number(),
    halfDays: z.number(),
    absent: z.number(),
    leave: z.number(),
    holidays: z.number(),
    weeklyOffs: z.number(),
    lopDays: z.number(),
    paidDays: z.number(),
  }),
  /** How the share of the month paid was reached. */
  factorExplain: z.string(),
  lines: z.array(payslipLineSchema),
  adjustments: z.array(payslipAdjustmentSchema),
  totals,
  warnings: z.array(z.object({ code: z.string(), message: z.string() })),
  bank: z.object({ accountName: z.string().nullable(), accountLast4: z.string().nullable(), ifsc: z.string().nullable() }),
  ids: z.object({ uan: z.string().nullable(), esiNumber: z.string().nullable(), pan: z.string().nullable() }),
  workState: z.string().nullable(),
  /** For the printed payslip's letterhead. */
  company: z.object({ name: z.string(), address: z.string() }).nullable(),
});
export type PayslipDto = z.infer<typeof payslipSchema>;

export const PAYROLL_KINDS = ['REGULAR', 'SETTLEMENT'] as const;

export const payrollRunSchema = z.object({
  id: z.string(),
  /** REGULAR: everyone's month. SETTLEMENT: one person's full and final settlement. */
  kind: z.enum(PAYROLL_KINDS),
  subject: z.object({ userId: z.string(), name: z.string() }).nullable(),
  month,
  status: z.enum(PAYROLL_STATUSES),
  /** Goes up each time the run is reopened. */
  revision: z.number().int(),
  totals: totals.extend({ people: z.number().int(), warnings: z.number().int() }),
  /** People left out and why (no salary set…). */
  skipped: z.array(z.object({ userId: z.string(), name: z.string(), reason: z.string() })),
  notes: z.array(z.string()),
  createdAt: z.string(),
  createdByName: z.string().nullable(),
  finalizedAt: z.string().nullable(),
  finalizedByName: z.string().nullable(),
  paidOn: ymd.nullable(),
  paymentRef: z.string().nullable(),
  history: z.array(z.object({ at: z.string(), byName: z.string().nullable(), action: z.string(), note: z.string().nullable() })),
});
export type PayrollRunDto = z.infer<typeof payrollRunSchema>;

export const payrollRunDetailSchema = payrollRunSchema.extend({ payslips: z.array(payslipSchema) });
export type PayrollRunDetailDto = z.infer<typeof payrollRunDetailSchema>;

export const createPayrollRunBodySchema = z.object({ month });
export const payrollRunParamsSchema = z.object({ id: objectId });
export const payslipParamsSchema = z.object({ id: objectId, userId: objectId });
export const adjustmentParamsSchema = payslipParamsSchema.extend({ adjustmentId: z.string().min(1).max(40) });

export const addAdjustmentBodySchema = z.object({
  label: z.string().trim().min(2).max(60),
  kind: z.enum(ADJUSTMENT_KINDS),
  /** Rupees. */
  amount: z.number().finite().positive().max(1_00_00_000),
  note: z.string().trim().max(200).nullable().default(null),
});
export type AddAdjustmentBodyDto = z.input<typeof addAdjustmentBodySchema>;

export const reopenPayrollBodySchema = z.object({ reason: z.string().trim().min(5).max(300) });
export const markPaidBodySchema = z.object({ paidOn: ymd, reference: z.string().trim().max(80).nullable().default(null) });
export type MarkPaidBodyDto = z.input<typeof markPaidBodySchema>;

export const PAYROLL_EXPORTS = ['register', 'bank', 'ecr', 'esi', 'pt', 'tds'] as const;
export const payrollExportParamsSchema = z.object({ id: objectId, kind: z.enum(PAYROLL_EXPORTS) });

export const myPayslipParamsSchema = z.object({ id: objectId });
export const myPayslipsSchema = z.array(
  z.object({ id: z.string(), month, status: z.enum(PAYROLL_STATUSES), net: z.number().int(), gross: z.number().int() }),
);
export type MyPayslipsDto = z.infer<typeof myPayslipsSchema>;
