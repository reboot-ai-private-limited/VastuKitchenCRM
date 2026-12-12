import { z } from 'zod';
import { stateCodeSchema } from './states.js';

/** Holidays, attendance corrections and the day ledger (ADR-0013, Phase 2). */

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');
const objectId = z.string().regex(/^[a-f0-9]{24}$/);

// ---- holidays ----

export const holidaySchema = z.object({
  id: z.string(),
  date: ymd,
  name: z.string(),
  /** Two-letter state codes; empty = everyone. */
  states: z.array(z.string()),
});
export type HolidayDto = z.infer<typeof holidaySchema>;

export const saveHolidayBodySchema = z.object({
  date: ymd,
  name: z.string().trim().min(1).max(80),
  states: z.array(stateCodeSchema).max(40).default([]),
});
export type SaveHolidayBodyDto = z.input<typeof saveHolidayBodySchema>;

/** Several holidays in one go: the add dialog, a CSV/Excel import, the West Bengal list. */
export const MAX_BULK_HOLIDAYS = 100;
export const saveHolidaysBulkBodySchema = z.array(saveHolidayBodySchema).min(1).max(MAX_BULK_HOLIDAYS);
export type SaveHolidaysBulkBodyDto = z.input<typeof saveHolidaysBulkBodySchema>;

export const HOLIDAY_BULK_STATUSES = ['created', 'duplicate', 'locked', 'failed'] as const;
export const holidayBulkResultSchema = z.object({
  /** 1-based position in the request. */
  row: z.number().int(),
  status: z.enum(HOLIDAY_BULK_STATUSES),
  /** Why a row was not saved; null when it was. */
  message: z.string().nullable(),
  holiday: holidaySchema.nullable(),
});
export const holidaysBulkResultSchema = z.object({
  created: z.number().int(),
  duplicates: z.number().int(),
  locked: z.number().int(),
  failed: z.number().int(),
  results: z.array(holidayBulkResultSchema),
});
export type HolidaysBulkResultDto = z.infer<typeof holidaysBulkResultSchema>;

export const holidayParamsSchema = z.object({ id: objectId });
export const holidaysQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100) });

// ---- regularization (a person asks to correct a day) ----

export const REGULARIZATION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;

export const regularizationSchema = z.object({
  id: z.string(),
  userId: z.string(),
  userName: z.string(),
  date: ymd,
  /** ISO instants on that date. */
  inAt: z.string(),
  outAt: z.string().nullable(),
  reason: z.string(),
  status: z.enum(REGULARIZATION_STATUSES),
  /** What the day showed when asked. */
  before: z.object({ inAt: z.string().nullable(), outAt: z.string().nullable() }),
  decidedByName: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
  /** The viewer may approve or reject it. */
  canDecide: z.boolean(),
});
export type RegularizationDto = z.infer<typeof regularizationSchema>;

export const requestRegularizationBodySchema = z.object({
  date: ymd,
  inAt: z.string().datetime({ offset: true }),
  outAt: z.string().datetime({ offset: true }).nullable(),
  reason: z.string().trim().min(3).max(300),
});
export type RequestRegularizationBodyDto = z.infer<typeof requestRegularizationBodySchema>;

export const decideRegularizationBodySchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().max(300).nullable().default(null),
});
export type DecideRegularizationBodyDto = z.input<typeof decideRegularizationBodySchema>;

export const regularizationParamsSchema = z.object({ id: objectId });
export const regularizationsQuerySchema = z.object({
  /** mine = my own requests; inbox = ones I may decide. */
  view: z.enum(['mine', 'inbox']).default('mine'),
  status: z.enum(REGULARIZATION_STATUSES).optional(),
});

// ---- day ledger ----

export const LEDGER_STATUSES = [
  'PRESENT',
  'HALF_DAY',
  'ABSENT',
  'WEEKLY_OFF',
  'HOLIDAY',
  'LEAVE',
  'FUTURE',
] as const;

export const ledgerDaySchema = z.object({
  date: ymd,
  status: z.enum(LEDGER_STATUSES),
  paid: z.number(),
  lop: z.number(),
  working: z.boolean(),
  late: z.boolean(),
  /** Left before the shift ended (only when the shift uses its hours). */
  leftEarly: z.boolean().default(false),
  /** `HH:MM` of the check-in / check-out, when there is one. */
  inTime: z.string().nullable().default(null),
  outTime: z.string().nullable().default(null),
  workedMinutes: z.number().nullable(),
  onOffDay: z.boolean(),
  holiday: z.string().nullable(),
  leaveType: z.string().nullable(),
  reason: z.string(),
  /** Overtime counted for the day (after the grace and block, or what HR typed). */
  overtimeMinutes: z.number().optional(),
  /** The hours beyond the day before the grace and block. */
  rawOvertime: z.number().optional(),
  /** HR typed the overtime. */
  otSet: z.boolean().optional(),
  /** HR changed the day. */
  edited: z.boolean().optional(),
  note: z.string().nullable().optional(),
  /** The records before HR's edit. */
  original: z.object({ status: z.string(), inTime: z.string().nullable(), outTime: z.string().nullable(), overtimeMinutes: z.number() }).nullable().optional(),
});
export type LedgerDayDto = z.infer<typeof ledgerDaySchema>;

export const ledgerSummarySchema = z.object({
  days: z.number(),
  workingDays: z.number(),
  present: z.number(),
  halfDays: z.number(),
  absent: z.number(),
  weeklyOffs: z.number(),
  holidays: z.number(),
  leave: z.number(),
  late: z.number(),
  lopDays: z.number(),
  paidDays: z.number(),
});
export type LedgerSummaryDto = z.infer<typeof ledgerSummarySchema>;

export const dayLedgerSchema = z.object({
  userId: z.string(),
  name: z.string(),
  month: z.string(),
  days: z.array(ledgerDaySchema),
  summary: ledgerSummarySchema,
});
export type DayLedgerDto = z.infer<typeof dayLedgerSchema>;

export const dayLedgerQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'A month as YYYY-MM'),
});
export const dayLedgerParamsSchema = z.object({ userId: objectId });

/** What happened to a person's overtime in the payroll of a month: paid, held back, and dues from before. */
export const overtimePayoutSchema = z.object({
  /** NOT_RUN: no payroll for the month yet. */
  status: z.enum(['NOT_RUN', 'DRAFT', 'FINALIZED']),
  runId: z.string().nullable(),
  /** Paid with this month's payslip, from this month's overtime. */
  paidMinutes: z.number().int(),
  paidAmount: z.number().int(),
  /** This month's overtime held back: due, to be paid later. */
  dueMinutes: z.number().int(),
  dueAmount: z.number().int(),
  /** Dues of earlier months (before this month's payslip). */
  previousDueMinutes: z.number().int(),
  previousDueAmount: z.number().int(),
  /** Of those, paid with this month's payslip. */
  duePaidMinutes: z.number().int(),
  duePaidAmount: z.number().int(),
  /** HR's saved choice for the month (null: none, so everything allowed is paid). */
  decision: z.object({ carryMinutes: z.number().int(), payDueMinutes: z.number().int() }).nullable().optional(),
});
export type OvertimePayoutDto = z.infer<typeof overtimePayoutSchema>;

/** One person's overtime for a month, from their punches and the company's overtime rule. */
export const overtimeMonthSchema = z.object({
  userId: z.string(),
  month: z.string(),
  /** Their rule pays overtime. */
  allowed: z.boolean(),
  ruleSummary: z.string(),
  standardMinutes: z.number(),
  graceMinutes: z.number().optional(),
  stepMinutes: z.number().optional(),
  byKind: z.object({ WORKING_DAY: z.number(), WEEKLY_OFF: z.number(), HOLIDAY: z.number() }),
  totalMinutes: z.number(),
  ratePerHour: z.number().nullable().optional(),
  payout: overtimePayoutSchema.optional(),
  days: z.array(
    z.object({
      date: ymd,
      minutes: z.number(),
      kind: z.enum(['WORKING_DAY', 'WEEKLY_OFF', 'HOLIDAY']),
      /** The hours beyond the day before the grace and the block. */
      rawMinutes: z.number().optional(),
      workedMinutes: z.number().nullable().optional(),
      inTime: z.string().nullable().optional(),
      outTime: z.string().nullable().optional(),
      edited: z.boolean().optional(),
      /** HR typed the overtime of this day. */
      set: z.boolean().optional(),
    }),
  ),
});
export type OvertimeMonthDto = z.infer<typeof overtimeMonthSchema>;

/** Everyone's overtime for a month in one table (Admin/HR). */
export const overtimeSheetSchema = z.object({
  month: z.string(),
  rows: z.array(
    z.object({
      userId: z.string(),
      name: z.string(),
      designation: z.string().nullable(),
      allowed: z.boolean(),
      totalMinutes: z.number(),
      byKind: z.object({ WORKING_DAY: z.number(), WEEKLY_OFF: z.number(), HOLIDAY: z.number() }),
      /** Rupees an hour when overtime is paid for them. */
      ratePerHour: z.number().nullable().optional(),
      payout: overtimePayoutSchema.optional(),
    }),
  ),
});
export type OvertimeSheetDto = z.infer<typeof overtimeSheetSchema>;

/** Everyone's month in one table (Admin/HR). */
export const ledgerMonthSchema = z.object({
  month: z.string(),
  rows: z.array(z.object({ userId: z.string(), name: z.string(), summary: ledgerSummarySchema })),
});
export type LedgerMonthDto = z.infer<typeof ledgerMonthSchema>;

// ---- HR edits one person's day (attendance) ----

const clockText = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time as HH:MM');
export const DAY_ADJUST_STATUSES = ['PRESENT', 'HALF_DAY', 'ABSENT', 'WEEKLY_OFF', 'HOLIDAY', 'LEAVE'] as const;

/**
 * What HR changes on one day. Anything left out stays as the records say; `inTime`/`outTime` of
 * null mean "no punch". Saving again replaces the earlier edit of that day.
 */
export const dayAdjustBodySchema = z.object({
  status: z.enum(DAY_ADJUST_STATUSES).optional(),
  inTime: clockText.nullable().optional(),
  outTime: clockText.nullable().optional(),
  /** Overtime for the day, in minutes (paid by the company rule, or by the person's own). */
  overtimeMinutes: z.number().int().min(0).max(24 * 60).optional(),
  /** On a leave day: loss of pay. */
  unpaid: z.boolean().optional(),
  note: z.string().trim().max(300).nullable().optional(),
});
export type DayAdjustBodyDto = z.infer<typeof dayAdjustBodySchema>;

export const dayAdjustParamsSchema = z.object({ userId: z.string().min(1), date: ymd });

export const dayAdjustmentSchema = z.object({
  userId: z.string(),
  date: ymd,
  status: z.enum(DAY_ADJUST_STATUSES).optional(),
  inTime: z.string().nullable().optional(),
  outTime: z.string().nullable().optional(),
  overtimeMinutes: z.number().optional(),
  unpaid: z.boolean().optional(),
  note: z.string().nullable(),
  at: z.string(),
});
export type DayAdjustmentDto = z.infer<typeof dayAdjustmentSchema>;
