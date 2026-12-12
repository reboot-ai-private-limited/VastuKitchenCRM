import { z } from 'zod';
import { attendanceTypeSchema } from './identity.js';

/** `YYYY-MM-DD` and `YYYY-MM`, in the business timezone. */
export const dateStringSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Use YYYY-MM-DD');
export const monthStringSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

/** How a day's attendance was recorded. */
export const ATTENDANCE_METHODS = ['GPS', 'BIOMETRIC_SIM', 'BIOMETRIC', 'MANUAL'] as const;
export const attendanceMethodSchema = z.enum(ATTENDANCE_METHODS);
export type AttendanceMethod = z.infer<typeof attendanceMethodSchema>;

export const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Metres. */
  accuracy: z.number().min(0).optional(),
});
export type LocationDto = z.infer<typeof locationSchema>;

/** PRESENT: has an in-time. ABSENT: working day with none. OFF: the weekly off. FUTURE: not yet. */
export const DAY_STATUSES = ['PRESENT', 'ABSENT', 'OFF', 'FUTURE'] as const;
export const dayStatusSchema = z.enum(DAY_STATUSES);
export type DayStatus = z.infer<typeof dayStatusSchema>;

export const attendanceDaySchema = z.object({
  date: z.string(),
  status: dayStatusSchema,
  offDay: z.boolean(),
  /** The holiday's name when the day is one. */
  holiday: z.string().nullable().optional(),
  inAt: z.string().nullable(),
  outAt: z.string().nullable(),
  method: attendanceMethodSchema.nullable(),
  inLocation: locationSchema.nullable(),
  outLocation: locationSchema.nullable(),
  /** A past day with an in-time but no out-time. */
  missingOut: z.boolean(),
  /** Changed by Admin/HR after it was recorded. */
  corrected: z.boolean(),
  note: z.string().nullable(),
});
export type AttendanceDayDto = z.infer<typeof attendanceDaySchema>;

/**
 * Body of POST /attendance/check-in and /check-out. `capturedAt` is for a punch made offline and sent
 * later: the moment the person actually tapped. The server accepts it only when it is not in the future
 * (a few minutes of clock skew are allowed) and not older than 36 hours; otherwise 400. Without it
 * the server clock decides. Replaying the same punch is harmless (one record per person per day).
 */
export const checkInBodySchema = z.object({
  location: locationSchema.optional(),
  capturedAt: z.string().datetime({ offset: true }).optional(),
});
export type CheckInBodyDto = z.infer<typeof checkInBodySchema>;

/** Admin/HR sets or corrects one person's day. Times are ISO instants on that date. */
export const setDayBodySchema = z.object({
  inAt: z.string().datetime({ offset: true }),
  outAt: z.string().datetime({ offset: true }).nullable().optional(),
  note: z.string().trim().min(1).max(200).optional(),
});
export type SetDayBodyDto = z.infer<typeof setDayBodySchema>;

export const attendanceUserDateParamsSchema = z.object({
  userId: z.string().min(1),
  date: dateStringSchema,
});
export const attendanceUserParamsSchema = z.object({ userId: z.string().min(1) });

export const monthQuerySchema = z.object({ month: monthStringSchema.optional() });
export const dateQuerySchema = z.object({ date: dateStringSchema.optional() });

export const attendanceMonthSchema = z.object({
  userId: z.string(),
  name: z.string(),
  month: z.string(),
  /** Days in the month that are not the weekly off. */
  workingDays: z.number().int(),
  /** Days with an in-time (including on a weekly off). */
  presentDays: z.number().int(),
  missingOutDays: z.number().int(),
  days: z.array(attendanceDaySchema),
});
export type AttendanceMonthDto = z.infer<typeof attendanceMonthSchema>;

/** The day as payroll counts it: the records with HR's edit over them, and the overtime. */
export const boardLedgerSchema = z.object({
  status: z.enum(['PRESENT', 'HALF_DAY', 'ABSENT', 'WEEKLY_OFF', 'HOLIDAY', 'LEAVE', 'FUTURE']),
  inTime: z.string().nullable(),
  outTime: z.string().nullable(),
  workedMinutes: z.number().nullable(),
  /** Overtime counted for the day (after the grace and the block, or what HR typed). */
  overtimeMinutes: z.number().int(),
  /** The hours beyond the day, before the grace and the block. */
  rawOvertime: z.number().int(),
  /** HR typed the overtime. */
  overtimeSet: z.boolean(),
  /** HR changed the day. */
  edited: z.boolean(),
  note: z.string().nullable(),
  leaveType: z.string().nullable(),
  /** What the records said before HR's edit. */
  original: z.object({ status: z.string(), inTime: z.string().nullable(), outTime: z.string().nullable(), overtimeMinutes: z.number() }).nullable(),
});
export type BoardLedgerDto = z.infer<typeof boardLedgerSchema>;

export const boardItemSchema = z.object({
  userId: z.string(),
  name: z.string(),
  designation: z.string().nullable(),
  attendanceType: attendanceTypeSchema,
  day: attendanceDaySchema,
  ledger: boardLedgerSchema.nullable().optional(),
});
export const boardSchema = z.object({
  date: z.string(),
  offDay: z.boolean(),
  counts: z.object({
    present: z.number().int(),
    absent: z.number().int(),
    missingOut: z.number().int(),
    halfDay: z.number().int().optional(),
    leave: z.number().int().optional(),
    /** Overtime of the day over everyone, in minutes. */
    overtimeMinutes: z.number().int().optional(),
  }),
  items: z.array(boardItemSchema),
});
export type BoardDto = z.infer<typeof boardSchema>;

/** The longest span the range summary answers for (about a quarter). */
export const MAX_RANGE_DAYS = 92;

/** `?from=YYYY-MM-DD&to=YYYY-MM-DD`, inclusive, from <= to, at most MAX_RANGE_DAYS days. */
export const rangeQuerySchema = z
  .object({ from: dateStringSchema, to: dateStringSchema })
  .refine((v) => v.from <= v.to, {
    message: 'The start date must not be after the end date',
    path: ['from'],
  })
  .refine(
    (v) =>
      (Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`)) / 86_400_000 <
      MAX_RANGE_DAYS,
    { message: `Pick at most ${MAX_RANGE_DAYS} days`, path: ['to'] },
  );

export const rangeItemSchema = z.object({
  userId: z.string(),
  name: z.string(),
  designation: z.string().nullable(),
  attendanceType: attendanceTypeSchema,
  present: z.number().int(),
  absent: z.number().int(),
  /** Weekly-off days nobody worked. */
  off: z.number().int(),
  missingOut: z.number().int(),
  /** Minutes between in and out, summed over the days that have both. */
  workedMinutes: z.number().int(),
  halfDay: z.number().int().optional(),
  leave: z.number().int().optional(),
  /** Days paid and days lost to loss of pay, as payroll counts them (days up to today). */
  paidDays: z.number().optional(),
  lopDays: z.number().optional(),
  /** Overtime over the range, in minutes. */
  overtimeMinutes: z.number().int().optional(),
});
export const rangeSchema = z.object({
  from: z.string(),
  to: z.string(),
  /** Days in the range that are not the weekly off and not in the future. */
  workingDays: z.number().int(),
  items: z.array(rangeItemSchema),
});
export type RangeDto = z.infer<typeof rangeSchema>;

export const simulateBodySchema = z.object({ days: z.number().int().min(1).max(60).default(14) });
export type SimulateBodyDto = z.infer<typeof simulateBodySchema>;
export const simulateResultSchema = z.object({
  created: z.number().int(),
  skipped: z.number().int(),
});

/* ── salary ───────────────────────────────────────────────────────────────── */

export const salaryRowSchema = z.object({
  userId: z.string(),
  name: z.string(),
  designation: z.string().nullable(),
  fixedSalary: z.number(),
  /** How this row was worked out: salaried (prorated), contractual daily or monthly. */
  basis: z.enum(['SALARIED', 'DAILY', 'MONTHLY']),
  /** Contractual, daily: the rate used. */
  dailyRate: z.number().nullable(),
  /** The weekly-off rule this person's working days were counted with. */
  weeklyOff: z.string().nullable(),
  presentDays: z.number().int(),
  workingDays: z.number().int(),
  /** fixedSalary × min(present, working) / working, to the rupee. */
  computedPayable: z.number().int(),
  /** What will be paid: the computed amount until an Admin/HR edits it. */
  payable: z.number().int(),
  edited: z.boolean(),
  note: z.string().nullable(),
});
export type SalaryRowDto = z.infer<typeof salaryRowSchema>;

export const salarySheetSchema = z.object({
  month: z.string(),
  /** False until someone generates it. */
  generated: z.boolean(),
  /** The weekly-off rule the working days were counted with. */
  weeklyOff: z.string().nullable(),
  workingDays: z.number().int().nullable(),
  finalizedAt: z.string().nullable(),
  rows: z.array(salaryRowSchema),
  totals: z.object({ fixedSalary: z.number().int(), payable: z.number().int() }),
});
export type SalarySheetDto = z.infer<typeof salarySheetSchema>;

export const salaryMonthParamsSchema = z.object({ month: monthStringSchema });
export const salaryRowParamsSchema = z.object({
  month: monthStringSchema,
  userId: z.string().min(1),
});

export const updateSalaryBodySchema = z.object({
  payable: z.number().int().min(0).max(100_000_000),
  note: z.string().trim().min(1).max(240).nullable().optional(),
});
export type UpdateSalaryBodyDto = z.infer<typeof updateSalaryBodySchema>;

/* ── monthly sales targets (rupees) ───────────────────────────────────────── */

export const setTargetBodySchema = z.object({
  /** Whole rupees. 0 clears the target for that month. */
  amount: z.number().int().min(0).max(1_000_000_000),
});
export type SetTargetBodyDto = z.infer<typeof setTargetBodySchema>;

export const targetRowSchema = z.object({
  userId: z.string(),
  amount: z.number().int(),
  /** The earlier month this amount was carried from; null when set for this month itself. */
  carriedFrom: monthStringSchema.nullable(),
});
export type TargetRowDto = z.infer<typeof targetRowSchema>;

export const targetsSheetSchema = z.object({
  month: monthStringSchema,
  rows: z.array(targetRowSchema),
});
export type TargetsSheetDto = z.infer<typeof targetsSheetSchema>;

