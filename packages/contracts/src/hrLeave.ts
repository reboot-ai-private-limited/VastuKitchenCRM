import { z } from 'zod';
import { EMPLOYMENT_TYPES } from './identity.js';

/** Leave types, balances (a ledger), requests (ADR-0013, Phase 3). Days are in halves (0.5). */

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');
const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const halves = z
  .number()
  .finite()
  .refine((n) => Number.isInteger(n * 4), 'Use whole, half or quarter days');

export const LEAVE_ACCRUALS = ['MONTHLY', 'YEARLY', 'NONE'] as const;

export const leaveTypeBodySchema = z.object({
  code: z.string().regex(/^[A-Z][A-Z0-9]{0,7}$/, 'Capital letters and digits, up to 8, e.g. CL'),
  name: z.string().trim().min(1).max(60),
  paid: z.boolean(),
  accrual: z.enum(LEAVE_ACCRUALS),
  accrualDays: halves.pipe(z.number().min(0).max(60)),
  /** null = everything carries over; 0 = nothing does. */
  carryForwardMax: z.number().min(0).max(365).nullable(),
  /** What is left is paid out in the final settlement when someone leaves. */
  encashOnExit: z.boolean().default(false),
  halfDayAllowed: z.boolean().default(true),
  usableOnProbation: z.boolean().default(true),
  /** Empty = everyone. */
  employmentTypes: z.array(z.enum(EMPLOYMENT_TYPES)).default([]),
  active: z.boolean().default(true),
});
export type LeaveTypeBodyDto = z.input<typeof leaveTypeBodySchema>;

export const leaveTypeSchema = leaveTypeBodySchema.extend({ id: z.string() }).required();
export type LeaveTypeDto = z.infer<typeof leaveTypeSchema>;
export const leaveTypeParamsSchema = z.object({ id: objectId });

export const LEAVE_ENTRY_KINDS = [
  'ACCRUAL',
  'USE',
  'CANCEL_USE',
  'CARRY_LAPSE',
  'ENCASH',
  'ADJUST',
] as const;
export const leaveEntrySchema = z.object({
  typeCode: z.string(),
  date: ymd,
  kind: z.enum(LEAVE_ENTRY_KINDS),
  days: z.number(),
  note: z.string(),
  byName: z.string().nullable(),
});
export type LeaveEntryDto = z.infer<typeof leaveEntrySchema>;

export const leaveBalanceSchema = z.object({
  typeCode: z.string(),
  name: z.string(),
  paid: z.boolean(),
  /** False for types without a balance (leave without pay). */
  tracked: z.boolean(),
  balance: z.number(),
  /** Asked for, not decided yet. */
  pending: z.number(),
  /** Taken this leave year. */
  usedThisYear: z.number(),
  /** What can still be asked for: balance − pending (null = no limit). */
  available: z.number().nullable(),
  /** The numbers that apply to this person now, and where they come from. */
  rule: z.object({
    accrualDays: z.number(),
    carryForwardMax: z.number().nullable(),
    /** TYPE = the leave type's own numbers; otherwise the scope of the entitlement rule that applies. */
    from: z.enum(['TYPE', 'ORG', 'EMPLOYMENT_TYPE', 'ROLE', 'EMPLOYEE']),
    /** Name of that role or person, when there is one. */
    fromName: z.string().nullable(),
  }),
});
export type LeaveBalanceDto = z.infer<typeof leaveBalanceSchema>;

export const personLeaveSchema = z.object({
  userId: z.string(),
  name: z.string(),
  leaveYear: z.object({ label: z.string(), start: ymd, end: ymd }),
  /** No joining date in the HR profile: nothing is earned until one is set. */
  joiningDate: ymd.nullable(),
  onProbationUntil: ymd.nullable(),
  balances: z.array(leaveBalanceSchema),
  /** Newest first. */
  entries: z.array(leaveEntrySchema),
});
export type PersonLeaveDto = z.infer<typeof personLeaveSchema>;

export const leaveBalancesSheetSchema = z.object({
  types: z.array(z.object({ code: z.string(), name: z.string() })),
  rows: z.array(
    z.object({
      userId: z.string(),
      name: z.string(),
      joiningDate: ymd.nullable(),
      balances: z.record(z.number()),
    }),
  ),
});
export type LeaveBalancesSheetDto = z.infer<typeof leaveBalancesSheetSchema>;

export const adjustLeaveBodySchema = z.object({
  userId: objectId,
  typeCode: z.string().min(1).max(8),
  days: halves.pipe(z.number().min(-365).max(365)).refine((n) => n !== 0, 'Not zero'),
  date: ymd,
  note: z.string().trim().min(3).max(200),
});
export type AdjustLeaveBodyDto = z.infer<typeof adjustLeaveBodySchema>;

// ---- requests ----

export const LEAVE_REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;

export const leaveRequestBodySchema = z
  .object({
    typeCode: z.string().min(1).max(8),
    from: ymd,
    to: ymd,
    /** Only for a single day. */
    halfDay: z.boolean().default(false),
    reason: z.string().trim().min(3).max(300),
  })
  .refine((b) => b.to >= b.from, { message: 'The last day is before the first', path: ['to'] })
  .refine((b) => !b.halfDay || b.from === b.to, {
    message: 'A half day is for one day',
    path: ['halfDay'],
  });
export type LeaveRequestBodyDto = z.input<typeof leaveRequestBodySchema>;

/** HR adds leave for a person: approved on the spot, paid by the leave type or marked unpaid. */
export const grantLeaveBodySchema = z
  .object({
    userId: objectId,
    typeCode: z.string().min(1).max(8),
    from: ymd,
    to: ymd,
    halfDay: z.boolean().default(false),
    /** Loss of pay for these days, whatever the leave type says; takes nothing from the balance. */
    unpaid: z.boolean().default(false),
    reason: z.string().trim().min(3).max(300),
  })
  .refine((b) => b.to >= b.from, { message: 'The last day is before the first', path: ['to'] })
  .refine((b) => !b.halfDay || b.from === b.to, { message: 'A half day is for one day', path: ['halfDay'] });
export type GrantLeaveBodyDto = z.input<typeof grantLeaveBodySchema>;

export const leaveQuoteSchema = z.object({
  days: z.number(),
  dates: z.array(ymd),
  balance: z.number().nullable(),
  availableAfter: z.number().nullable(),
  /** Why it cannot be asked for, or null. */
  problem: z.string().nullable(),
});
export type LeaveQuoteDto = z.infer<typeof leaveQuoteSchema>;

export const leaveRequestSchema = z.object({
  id: z.string(),
  userId: z.string(),
  userName: z.string(),
  typeCode: z.string(),
  typeName: z.string(),
  from: ymd,
  to: ymd,
  halfDay: z.boolean(),
  days: z.number(),
  reason: z.string(),
  /** Loss of pay, whatever the type says. */
  unpaid: z.boolean().optional(),
  /** Added by HR for the person. */
  byHr: z.boolean().optional(),
  status: z.enum(LEAVE_REQUEST_STATUSES),
  decidedByName: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
  canDecide: z.boolean(),
  /** The person may still cancel it (pending, or approved and not started). */
  canCancel: z.boolean(),
});
export type LeaveRequestDto = z.infer<typeof leaveRequestSchema>;

export const leaveRequestParamsSchema = z.object({ id: objectId });
export const leaveRequestsQuerySchema = z.object({
  view: z.enum(['mine', 'inbox', 'all']).default('mine'),
  status: z.enum(LEAVE_REQUEST_STATUSES).optional(),
});
export const decideLeaveBodySchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().max(300).nullable().default(null),
});
export type DecideLeaveBodyDto = z.input<typeof decideLeaveBodySchema>;
export const personLeaveParamsSchema = z.object({ userId: objectId });
