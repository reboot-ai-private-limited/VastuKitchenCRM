import { z } from 'zod';

/** Probation, contracts and leaving (ADR-0013, Phase 5). */

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');
const objectId = z.string().regex(/^[a-f0-9]{24}$/);

export const LIFECYCLE_EVENT_TYPES = [
  'PROBATION_CONFIRMED',
  'PROBATION_EXTENDED',
  'DEPARTMENT_TRANSFERRED',
  'DESIGNATION_CHANGED',
  'DETAILS_REOPENED',
  'DETAILS_CLOSED',
  'EXIT_STARTED',
  'EXIT_CANCELLED',
  'SETTLEMENT_STARTED',
  'EXITED',
] as const;

export const transferDepartmentBodySchema = z.object({
  fromDepartmentId: objectId.nullable(),
  departmentId: objectId,
  reportingManagerId: objectId.nullable().optional(),
  date: z.string().date(),
  reason: z.string().trim().min(3).max(300),
});
export type TransferDepartmentBodyDto = z.infer<typeof transferDepartmentBodySchema>;

export const lifecycleEventSchema = z.object({
  type: z.enum(LIFECYCLE_EVENT_TYPES),
  date: ymd,
  note: z.string().nullable(),
  byName: z.string().nullable(),
  at: z.string(),
});
export type LifecycleEventDto = z.infer<typeof lifecycleEventSchema>;

export const personLifecycleSchema = z.object({
  userId: z.string(),
  name: z.string(),
  status: z.enum(['ACTIVE', 'NOTICE', 'EXITED']),
  joiningDate: ymd.nullable(),
  probationEndsOn: ymd.nullable(),
  confirmedOn: ymd.nullable(),
  contractEndsOn: ymd.nullable(),
  resignedOn: ymd.nullable(),
  lastWorkingDay: ymd.nullable(),
  exitReason: z.string().nullable(),
  loginDisabledAt: z.string().nullable(),
  noticeWaived: z.boolean(),
  /** Notice this person owes now, from HR settings (on probation or confirmed). */
  noticeDays: z.number(),
  /** The final settlement run, once started. */
  settlementRunId: z.string().nullable(),
  events: z.array(lifecycleEventSchema),
});
export type PersonLifecycleDto = z.infer<typeof personLifecycleSchema>;

export const lifecycleParamsSchema = z.object({ userId: objectId });

export const confirmProbationBodySchema = z.object({
  date: ymd,
  note: z.string().trim().max(300).nullable().default(null),
});
export const extendProbationBodySchema = z.object({
  probationEndsOn: ymd,
  reason: z.string().trim().min(3).max(300),
});
export const startExitBodySchema = z
  .object({
    resignedOn: ymd,
    lastWorkingDay: ymd,
    reason: z.string().trim().min(2).max(300),
    disableImmediately: z.boolean().default(false),
    noticeWaived: z.boolean().default(false),
  })
  .refine((b) => b.lastWorkingDay >= b.resignedOn, {
    message: 'The last working day is before the resignation',
    path: ['lastWorkingDay'],
  });
export type StartExitBodyDto = z.input<typeof startExitBodySchema>;
export const cancelExitBodySchema = z.object({ reason: z.string().trim().min(3).max(300) });

export const LIFECYCLE_ALERT_KINDS = [
  'PROBATION_ENDING',
  'PROBATION_OVERDUE',
  'CONTRACT_ENDING',
  'LEAVING',
  'SETTLEMENT_DUE',
] as const;
export const lifecycleAlertSchema = z.object({
  userId: z.string(),
  name: z.string(),
  kind: z.enum(LIFECYCLE_ALERT_KINDS),
  date: ymd,
  /** Negative = past. */
  daysLeft: z.number().int(),
});
export type LifecycleAlertDto = z.infer<typeof lifecycleAlertSchema>;
