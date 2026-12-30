import { z } from 'zod';

/** Payroll runs and payslips (ADR-0013, Phase 4). Money is integer PAISE. */

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'A month as YYYY-MM');
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');

export const PAYROLL_STATUSES = ['DRAFT', 'FINALIZED', 'PAID'] as const;
export const PAYSLIP_BASES = ['STRUCTURE', 'FIXED', 'DAILY', 'MONTHLY_FLAT'] as const;
export const ADJUSTMENT_KINDS = ['EARNING', 'DEDUCTION'] as const;

const totals = z.object({
  gross: z.number().int(),
  deductions: z.number().int(),
  employer: z.number().int(),
  net: z.number().int(),
});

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
  /** A loan or advance recovery: what is owed and the most that can be taken now (paise). */
  loan: z.object({ loanId: z.string(), balance: z.number().int(), max: z.number().int(), overridden: z.boolean() }).optional(),
});
export type PayslipAdjustmentDto = z.infer<typeof payslipAdjustmentSchema>;

const overtimeMinutes = z.object({
  WORKING_DAY: z
    .number()
    .int()
    .min(0)
    .max(24 * 60 * 31),
  WEEKLY_OFF: z
    .number()
    .int()
    .min(0)
    .max(24 * 60 * 31),
  HOLIDAY: z
    .number()
    .int()
    .min(0)
    .max(24 * 60 * 31),
});
export type OvertimeMinutesDto = z.infer<typeof overtimeMinutes>;

/** Overtime time and its money (paise). */
export const overtimeMoney = z.object({ minutes: z.number().int(), amount: z.number().int() });
export type OvertimeMoneyDto = z.infer<typeof overtimeMoney>;

/**
 * Overtime on a payslip: what the punches show and what is paid. Payslips finalized before overtime
 * became one simple rule keep their old figures (three multipliers, HR's own `hr` block), so those
 * fields stay; new payslips carry a fixed rate an hour (no multipliers) and `hr` is null.
 */
export const payslipOvertimeSchema = z.object({
  /** The company's overtime rule pays overtime. */
  allowed: z.boolean(),
  /** In words: "Overtime is paid at ₹100 an hour after 8h a day." or "Overtime is not paid." */
  ruleSummary: z.string(),
  standardMinutes: z.number(),
  /** Leftover minutes ignored and the block overtime is counted in; missing on old payslips (none, by the minute). */
  graceMinutes: z.number().int().optional(),
  stepMinutes: z.number().int().optional(),
  /** Paise paid for each overtime hour (old payslips: the hourly pay before the multipliers). */
  ratePerHour: z.number().int(),
  /** Old payslips only: what the rate was multiplied by, by kind of day. Missing on new ones. */
  multipliers: z.object({ WORKING_DAY: z.number(), WEEKLY_OFF: z.number(), HOLIDAY: z.number() }).nullable(),
  /** Worked out from the punches (and the day table), whether or not it is paid. */
  system: overtimeMinutes,
  /** Only on old payslips: HR's own figures, with who and why. */
  hr: z
    .object({
      minutes: overtimeMinutes,
      note: z.string().nullable(),
      byName: z.string().nullable(),
      at: z.string(),
    })
    .nullable(),
  /** What is paid. */
  effective: overtimeMinutes,
  /** Paise. */
  amount: z.number().int(),
  /** This month's overtime held back for a later month. */
  carry: overtimeMoney.nullable().optional(),
  /** Dues of earlier months paid with this payslip. */
  duePaid: overtimeMoney.nullable().optional(),
  /** What earlier months had carried and not paid out, before this payslip. */
  dueBefore: overtimeMoney.nullable().optional(),
  /** Still due after this payslip. */
  dueAfter: overtimeMoney.optional(),
});
export type PayslipOvertimeDto = z.infer<typeof payslipOvertimeSchema>;

export const PAYROLL_DAY_STATUSES = ['PRESENT', 'HALF_DAY', 'ABSENT', 'WEEKLY_OFF', 'HOLIDAY', 'LEAVE'] as const;
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time as HH:MM');

/** One day of the month as payroll counted it, and whether HR changed it by hand. */
export const payslipDayRowSchema = z.object({
  date: ymd,
  status: z.enum([...PAYROLL_DAY_STATUSES, 'FUTURE']),
  inTime: z.string().nullable(),
  outTime: z.string().nullable(),
  workedMinutes: z.number().int().nullable(),
  /** Overtime minutes for the day. */
  overtimeMinutes: z.number().int(),
  /** HR typed the overtime of this day (so it is paid even when the company rule is off). */
  overtimeSet: z.boolean(),
  /** Share of the day paid: 1, 0.5 or 0. */
  paid: z.number(),
  /** Share of the day lost to loss of pay. */
  lop: z.number(),
  /** A weekly off, a holiday or a day worked on one. */
  working: z.boolean(),
  /** Why the status (holiday name, leave type, ...). */
  reason: z.string(),
  edited: z.boolean(),
  note: z.string().nullable(),
  /** What the attendance records said before the edit (only on edited days). */
  original: z
    .object({
      status: z.enum([...PAYROLL_DAY_STATUSES, 'FUTURE']),
      inTime: z.string().nullable(),
      outTime: z.string().nullable(),
      overtimeMinutes: z.number().int(),
    })
    .nullable(),
});
export type PayslipDayRowDto = z.infer<typeof payslipDayRowSchema>;

export const payslipSchema = z.object({
  id: z.string(),
  runId: z.string(),
  month,
  status: z.enum(PAYROLL_STATUSES),
  userId: z.string(),
  name: z.string(),
  isWorker: z.boolean().optional(),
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
  bank: z.object({
    accountName: z.string().nullable(),
    accountLast4: z.string().nullable(),
    ifsc: z.string().nullable(),
  }),
  ids: z.object({
    uan: z.string().nullable(),
    esiNumber: z.string().nullable(),
    pan: z.string().nullable(),
  }),
  workState: z.string().nullable(),
  overtime: payslipOvertimeSchema.nullable(),
  /** The month day by day, as counted (with HR's edits applied). Empty when attendance is not tracked or for old payslips. */
  dayRows: z.array(payslipDayRowSchema),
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
  history: z.array(
    z.object({
      at: z.string(),
      byName: z.string().nullable(),
      action: z.string(),
      note: z.string().nullable(),
    }),
  ),
});
export type PayrollRunDto = z.infer<typeof payrollRunSchema>;

export const payrollRunDetailSchema = payrollRunSchema.extend({ lastWorkingDay: ymd.nullable().optional(), payslips: z.array(payslipSchema) });
export type PayrollRunDetailDto = z.infer<typeof payrollRunDetailSchema>;

export const createPayrollRunBodySchema = z.object({ month });
export const payrollRunParamsSchema = z.object({ id: objectId });
export const payslipParamsSchema = z.object({ id: objectId, userId: objectId });
export const adjustmentParamsSchema = payslipParamsSchema.extend({
  adjustmentId: z.string().min(1).max(40),
});

export const addAdjustmentBodySchema = z.object({
  label: z.string().trim().min(2).max(60),
  kind: z.enum(ADJUSTMENT_KINDS),
  /** Rupees. */
  amount: z.number().finite().positive().max(1_00_00_000),
  note: z.string().trim().max(200).nullable().default(null),
});
export type AddAdjustmentBodyDto = z.input<typeof addAdjustmentBodySchema>;

export const setLoanRecoveryBodySchema = z.object({
  /** Rupees taken this month; 0 skips it. */
  amount: z.number().finite().min(0).max(1_00_00_000),
  note: z.string().trim().max(200).nullable().default(null),
});
export type SetLoanRecoveryBodyDto = z.input<typeof setLoanRecoveryBodySchema>;

/** HR's hand edit of one day of the draft month. Leave a field out to keep what the attendance records say. */
export const dayOverrideSchema = z.object({
  date: ymd,
  status: z.enum(PAYROLL_DAY_STATUSES).optional(),
  /** `null` = no check-in. */
  inTime: clock.nullable().optional(),
  /** `null` = no check-out. */
  outTime: clock.nullable().optional(),
  /** Overtime for the day, in minutes; paid even when the company rule is off. */
  overtimeMinutes: z
    .number()
    .int()
    .min(0)
    .max(24 * 60)
    .optional(),
  note: z.string().trim().max(200).nullable().optional(),
});
export type DayOverrideDto = z.infer<typeof dayOverrideSchema>;

/** Replaces all of a person's day edits for the draft month; an empty list goes back to the attendance records. */
export const setPayslipDaysBodySchema = z.object({
  overrides: z.array(dayOverrideSchema).max(31),
});
export type SetPayslipDaysBodyDto = z.input<typeof setPayslipDaysBodySchema>;

/** What to do with a person's overtime on a draft payslip. */
export const setOvertimePlanBodySchema = z.object({
  /** Minutes of this month's overtime to hold back (due, paid with a later month). */
  carryMinutes: z.number().int().min(0).max(24 * 60 * 31),
  /** Minutes of the dues of earlier months to pay with this payslip. */
  payDueMinutes: z.number().int().min(0).max(24 * 60 * 31 * 12),
});
export type SetOvertimePlanBodyDto = z.input<typeof setOvertimePlanBodySchema>;

export const reopenPayrollBodySchema = z.object({ reason: z.string().trim().min(5).max(300) });
/** Finalize some people (listed) or everyone who is ready (left out). */
export const finalizePayrollBodySchema = z.object({ zeroReason: z.string().trim().min(1).max(300).optional(), userIds: z.array(objectId).min(1).max(500).optional() });
export type FinalizePayrollBodyDto = z.input<typeof finalizePayrollBodySchema>;
export const reopenPayslipParamsSchema = z.object({ id: objectId, userId: objectId });
export const markPaidBodySchema = z.object({
  paidOn: ymd,
  reference: z.string().trim().max(80).nullable().default(null),
  /** Only these people; left out: everyone finalized and not yet paid. */
  userIds: z.array(objectId).min(1).max(500).optional(),
});
export type MarkPaidBodyDto = z.input<typeof markPaidBodySchema>;

export const PAYROLL_EXPORTS = ['register', 'bank', 'ecr', 'esi', 'pt', 'tds'] as const;
export const payrollExportParamsSchema = z.object({ id: objectId, kind: z.enum(PAYROLL_EXPORTS) });

export const myPayslipParamsSchema = z.object({ id: objectId });
export const myPayslipsSchema = z.array(
  z.object({
    id: z.string(),
    month,
    status: z.enum(PAYROLL_STATUSES),
    net: z.number().int(),
    gross: z.number().int(),
  }),
);
export type MyPayslipsDto = z.infer<typeof myPayslipsSchema>;

/** HR's overtime choice for one person and month, made from the Overtime page. */
export const overtimeDecisionBodySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  /** Minutes of the month's overtime to hold back; a big number holds everything. */
  carryMinutes: z.number().int().min(0).max(24 * 60 * 31),
  /** Minutes of earlier months' dues to pay with this month. */
  payDueMinutes: z.number().int().min(0).max(24 * 60 * 31 * 12),
});
export type OvertimeDecisionBodyDto = z.input<typeof overtimeDecisionBodySchema>;

/** The same choice for several people at once. */
export const overtimeDecisionBulkBodySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  userIds: z.array(z.string().min(1)).min(1).max(500),
  action: z.enum(['PAY_ALL', 'HOLD_ALL', 'PAY_DUES']),
});
export type OvertimeDecisionBulkBodyDto = z.input<typeof overtimeDecisionBulkBodySchema>;

export const overtimeDecisionResultSchema = z.object({
  /** People whose choice was saved. */
  saved: z.number().int(),
  /** People left alone, with the reason (month finalized, not paid by their setting…). */
  skipped: z.array(z.object({ userId: z.string(), name: z.string(), reason: z.string() })),
});
export type OvertimeDecisionResultDto = z.infer<typeof overtimeDecisionResultSchema>;

export const overtimeHistoryEventSchema = z.object({
  at: z.string(),
  kind: z.enum(['DAY_EDITED', 'CHOICE', 'PAID', 'HELD', 'DUES_PAID', 'PAYROLL']),
  /** The month the overtime belongs to (or the payroll month). */
  month: z.string(),
  title: z.string(),
  detail: z.string().nullable(),
  byName: z.string().nullable(),
});
export const overtimeHistorySchema = z.object({
  userId: z.string(),
  name: z.string(),
  events: z.array(overtimeHistoryEventSchema),
});
export type OvertimeHistoryDto = z.infer<typeof overtimeHistorySchema>;

/** Where the email of one finalized payslip stands. NOT_SENT: never asked for. */
export const PAYSLIP_EMAIL_STATUSES = ['NOT_SENT', 'QUEUED', 'SENDING', 'SENT', 'FAILED', 'NO_EMAIL', 'CANCELLED'] as const;
export type PayslipEmailStatus = (typeof PAYSLIP_EMAIL_STATUSES)[number];
export const payslipEmailsSchema = z.object({
  /** False: the server has no mail account, so nothing can be sent. */
  configured: z.boolean(),
  rows: z.array(
    z.object({
      userId: z.string(),
      name: z.string(),
      status: z.enum(PAYSLIP_EMAIL_STATUSES),
      to: z.string().nullable(),
      error: z.string().nullable(),
      sentAt: z.string().nullable(),
    }),
  ),
});
export type PayslipEmailsDto = z.infer<typeof payslipEmailsSchema>;
/** Send (again) to these people; left out: everyone finalized whose payslip has not gone. */
export const sendPayslipEmailsBodySchema = z.object({ userIds: z.array(objectId).min(1).optional() });
