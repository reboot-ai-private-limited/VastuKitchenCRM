import { z } from 'zod';
import { isStateCode, stateCodeSchema } from './states.js';
import { EMPLOYMENT_TYPES } from './identity.js';

/**
 * HR Settings (ADR-0013). Each POLICY TYPE has a default; an org changes it FROM A DATE, so a
 * change never rewrites the past. A version can be scoped to a role, a designation, an employment
 * type or one employee. The most specific scope that has a version in force wins.
 */

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');
const rupees = z.number().finite().min(0).max(1_00_00_000);
const rate = z.number().finite().min(0).max(1);

// ---- statutory.in ----

export const ptSlabSchema = z.object({
  from: rupees,
  to: rupees.nullable(),
  amount: rupees,
});
export const ptStateRuleSchema = z.object({
  slabs: z.array(ptSlabSchema).max(20),
  monthOverrides: z
    .record(z.string().regex(/^(1[0-2]|[1-9])$/), z.object({ fromGross: rupees, amount: rupees }))
    .optional(),
});
export const indiaStatutorySchema = z.object({
  epf: z.object({
    employeeRate: rate,
    employerRate: rate,
    epsRate: rate,
    wageCeiling: rupees,
    capAtCeiling: z.boolean(),
  }),
  esi: z.object({ employeeRate: rate, employerRate: rate, wageCeiling: rupees }),
  /** State code → slabs; `DEFAULT` applies to states without their own. */
  pt: z.record(
    z
      .string()
      .refine(
        (k: string): boolean => k === 'DEFAULT' || isStateCode(k),
        'Choose a state from the list',
      ),
    ptStateRuleSchema,
  ),
  minWageShare: rate,
  /** Labour Welfare Fund by state (2-letter code): amounts and the months (1–12) they are taken in. */
  lwf: z
    .record(
      stateCodeSchema,
      z.object({
        employee: rupees,
        employer: rupees,
        months: z.array(z.number().int().min(1).max(12)).min(1).max(12),
      }),
    )
    .optional(),
  /** Most gratuity paid to one person (rupees). Missing = ₹20 lakh. */
  gratuityCap: rupees.optional(),
});
export type IndiaStatutoryDto = z.infer<typeof indiaStatutorySchema>;

// ---- probation ----

export const probationPolicySchema = z.object({
  /** Months of probation from the joining date; 0 = none. */
  months: z.number().int().min(0).max(24),
  noticeDaysOnProbation: z.number().int().min(0).max(365),
  noticeDaysConfirmed: z.number().int().min(0).max(365),
});
export type ProbationPolicyDto = z.infer<typeof probationPolicySchema>;

// ---- payCycle ----

export const PRORATION_BASES = ['CALENDAR_DAYS', 'WORKING_DAYS', 'FIXED_30', 'FIXED_26'] as const;
export const payCyclePolicySchema = z.object({
  /** What one day's pay is divided by when a month is prorated. */
  prorationBasis: z.enum(PRORATION_BASES),
  /** Day of the next month salaries are paid on (for the payroll calendar). */
  payDay: z.number().int().min(1).max(31),
});
export type PayCyclePolicyDto = z.infer<typeof payCyclePolicySchema>;

// ---- weeklyOff ----

/** Same rule text as the old setting: "SUN", "SUN; SAT:1,3". Checked by the API. */
export const weeklyOffPolicySchema = z.object({ rule: z.string().trim().min(3).max(100) });
export type WeeklyOffPolicyDto = z.infer<typeof weeklyOffPolicySchema>;

// ---- attendance ----

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time as HH:MM');
export const attendancePolicySchema = z
  .object({
    /** What HR calls this shift ("General", "Factory"). */
    name: z.string().trim().min(1).max(40).default('General'),
    shiftStart: clock,
    /** Shown on the Shifts table; late, full-day and half-day maths use the start and the hours below. */
    shiftEnd: clock.nullable().default(null),
    /** Unpaid break inside the shift, for display. */
    breakMinutes: z.number().int().min(0).max(240).default(0),
    /** Count the day against the shift: full day = end − start − break, break not counted as work. Off: only the hours below. */
    useShiftHours: z.boolean().default(false),
    graceMinutes: z.number().int().min(0).max(240),
    /** 0 = any check-in is a full day. */
    fullDayHours: z.number().min(0).max(24),
    /** 0 = anything short of a full day is a half day. */
    halfDayHours: z.number().min(0).max(24),
    /** 0 = late marks cost nothing. */
    lateMarksPerHalfDay: z.number().int().min(0).max(31),
    missingCheckout: z.enum(['FULL', 'HALF']),
  })
  .refine((p) => p.shiftEnd === null || p.shiftEnd > p.shiftStart, {
    message: 'The shift must end after it starts',
    path: ['shiftEnd'],
  })
  .refine((p) => !p.useShiftHours || p.shiftEnd !== null, {
    message: 'Set when the shift ends to use shift hours',
    path: ['shiftEnd'],
  })
  .refine(
    (p) =>
      !p.useShiftHours ||
      p.shiftEnd === null ||
      (p.shiftEnd > p.shiftStart &&
        Number(p.shiftEnd.slice(0, 2)) * 60 +
          Number(p.shiftEnd.slice(3)) -
          Number(p.shiftStart.slice(0, 2)) * 60 -
          Number(p.shiftStart.slice(3)) >
          p.breakMinutes),
    { message: 'The break is longer than the shift', path: ['breakMinutes'] },
  );
export type AttendancePolicyDto = z.infer<typeof attendancePolicySchema>;

// ---- leaveYear ----

export const leaveYearPolicySchema = z.object({
  /** 1 = January–December, 4 = April–March. */
  startMonth: z.number().int().min(1).max(12),
});
export type LeaveYearPolicyDto = z.infer<typeof leaveYearPolicySchema>;

// ---- incomeTax ----

export const incomeTaxPolicySchema = z.object({
  /** Off: payroll takes no TDS (e.g. everyone below the tax limit). */
  enabled: z.boolean(),
  /** New regime slabs: each from a yearly income, at a rate 0–1. The first starts at 0. */
  slabs: z
    .array(z.object({ from: z.number().min(0).max(1_00_00_00_000), rate }))
    .min(1)
    .max(15),
  standardDeduction: rupees,
  /** Taxable income up to this pays nothing (rebate). */
  rebateLimit: z.number().min(0).max(1_00_00_00_000),
  cess: rate,
});
export type IncomeTaxPolicyDto = z.infer<typeof incomeTaxPolicySchema>;

// ---- leaveEntitlement ----

const quarterDays = (max: number) =>
  z
    .number()
    .finite()
    .min(0)
    .max(max)
    .refine((n) => Number.isInteger(n * 4), 'Use whole, half or quarter days');
export const entitlementOverrideSchema = z.object({
  typeCode: z.string().regex(/^[A-Z][A-Z0-9]{0,7}$/),
  /** false: this leave type is not for them. */
  eligible: z.boolean().optional(),
  accrualDays: quarterDays(60).optional(),
  /** null = everything carries over; a number caps it. */
  carryForwardMax: z.number().min(0).max(365).nullable().optional(),
  usableOnProbation: z.boolean().optional(),
  /** Extra days after N years of service (the highest reached applies). */
  tenureBonus: z
    .array(z.object({ afterYears: z.number().int().min(1).max(50), extraDays: quarterDays(60) }))
    .max(10)
    .optional(),
});
export const leaveEntitlementPolicySchema = z.object({
  overrides: z.array(entitlementOverrideSchema).max(30),
});
export type LeaveEntitlementPolicyDto = z.infer<typeof leaveEntitlementPolicySchema>;

// ---- overtime ----

const multiplier = z.number().finite().min(0).max(5);
const capMinutes = z
  .number()
  .int()
  .min(30)
  .max(24 * 60 * 31)
  .nullable();
export const overtimePolicySchema = z.object({
  /** OFF: overtime is not paid (the default). */
  mode: z.enum(['OFF', 'PAY']),
  /** Minutes in a standard working day; overtime starts after it. */
  standardMinutes: z.number().int().min(60).max(960),
  /** A day with less overtime than this counts as none. */
  minMinutesToCount: z.number().int().min(0).max(240),
  /** Round each day down to this many minutes; 0 = none. */
  roundTo: z.union([z.literal(0), z.literal(5), z.literal(10), z.literal(15), z.literal(30)]),
  /** Times the hourly rate, by kind of day. */
  multipliers: z.object({ WORKING_DAY: multiplier, WEEKLY_OFF: multiplier, HOLIDAY: multiplier }),
  /** What the hourly rate comes from: full gross, wages (Basic + DA), or a fixed rate. */
  rateBase: z.enum(['GROSS', 'WAGES', 'FIXED']),
  /** Days a month's pay is divided by. */
  divisorDays: z.union([z.literal('WORKING'), z.literal(26), z.literal(30)]),
  /** Rupees an hour when rateBase is FIXED. */
  fixedPerHour: rupees,
  /** Most overtime a day / week / month, in minutes (a breach warns, never blocks). */
  caps: z.object({ dayMinutes: capMinutes, weekMinutes: capMinutes, monthMinutes: capMinutes }),
});
export type OvertimePolicyDto = z.infer<typeof overtimePolicySchema>;

// ---- registry ----

export const HR_POLICY_TYPES = [
  'statutory.in',
  'probation',
  'payCycle',
  'weeklyOff',
  'attendance',
  'leaveYear',
  'incomeTax',
  'leaveEntitlement',
  'overtime',
] as const;
export const hrPolicyTypeSchema = z.enum(HR_POLICY_TYPES);
export type HrPolicyType = z.infer<typeof hrPolicyTypeSchema>;

export const HR_POLICY_PAYLOAD_SCHEMAS = {
  'statutory.in': indiaStatutorySchema,
  probation: probationPolicySchema,
  payCycle: payCyclePolicySchema,
  weeklyOff: weeklyOffPolicySchema,
  attendance: attendancePolicySchema,
  leaveYear: leaveYearPolicySchema,
  incomeTax: incomeTaxPolicySchema,
  leaveEntitlement: leaveEntitlementPolicySchema,
  overtime: overtimePolicySchema,
} as const satisfies Record<HrPolicyType, z.ZodTypeAny>;

export type HrPolicyPayload<T extends HrPolicyType> = z.infer<
  (typeof HR_POLICY_PAYLOAD_SCHEMAS)[T]
>;

export const HR_SCOPE_LEVELS = [
  'ORG',
  'EMPLOYMENT_TYPE',
  'ROLE',
  'DESIGNATION',
  'EMPLOYEE',
] as const;
export const hrScopeLevelSchema = z.enum(HR_SCOPE_LEVELS);
export type HrScopeLevel = z.infer<typeof hrScopeLevelSchema>;

export const hrScopeSchema = z
  .object({ level: hrScopeLevelSchema, ref: z.string().trim().max(64).nullable() })
  .refine((s) => (s.level === 'ORG') === (s.ref === null), {
    message: 'ORG has no ref; every other scope needs one',
  });
export type HrScopeDto = z.infer<typeof hrScopeSchema>;

export const hrPolicyVersionSchema = z.object({
  scope: hrScopeSchema,
  /** What `scope.ref` is called: a person's name for EMPLOYEE, else the ref itself. */
  refName: z.string().nullable(),
  effectiveFrom: ymd,
  payload: z.unknown(),
  note: z.string().nullable(),
  changedById: z.string().nullable(),
  changedByName: z.string().nullable(),
  changedAt: z.string(),
});
export type HrPolicyVersionDto = z.infer<typeof hrPolicyVersionSchema>;

export const hrPolicySchema = z.object({
  type: hrPolicyTypeSchema,
  label: z.string(),
  description: z.string(),
  /** Changing it moves money: the UI asks for a confirmation and shows a badge. */
  highImpact: z.boolean(),
  default: z.unknown(),
  /** The org-wide value in force today. */
  current: z.unknown(),
  isDefault: z.boolean(),
  /** The org-wide version in force today; null = the default. */
  currentVersion: hrPolicyVersionSchema.nullable(),
  /** Every version, newest date first. */
  versions: z.array(hrPolicyVersionSchema),
  /** Who a version may be aimed at. Just ORG = company-wide only. */
  scopes: z.array(hrScopeLevelSchema),
});
export type HrPolicyDto = z.infer<typeof hrPolicySchema>;

export const hrPolicyExplainQuerySchema = z.object({
  userId: z.string().regex(/^[a-f0-9]{24}$/),
  date: ymd.optional(),
});

/** Which rule applies to one person on a date, and why. */
export const hrPolicyExplainSchema = z.object({
  type: hrPolicyTypeSchema,
  userId: z.string(),
  name: z.string(),
  designation: z.string().nullable(),
  date: ymd,
  value: z.unknown(),
  /** No version in force at any scope: the company default applies. */
  isDefault: z.boolean(),
  source: z
    .object({
      scope: hrScopeSchema,
      effectiveFrom: ymd,
      note: z.string().nullable(),
      changedByName: z.string().nullable(),
    })
    .nullable(),
  /** Every scope looked at, most specific first. */
  chain: z.array(
    z.object({
      level: hrScopeLevelSchema,
      ref: z.string().nullable(),
      effectiveFrom: ymd.nullable(),
      won: z.boolean(),
    }),
  ),
});
export type HrPolicyExplainDto = z.infer<typeof hrPolicyExplainSchema>;

export const hrPolicyPreviewSchema = z.object({
  effectiveFrom: ymd,
  /** People the rule could reach (active staff). */
  considered: z.number().int(),
  /** The ones whose value would change, with what they have now and what they would have. */
  changed: z.array(
    z.object({
      userId: z.string(),
      name: z.string(),
      designation: z.string().nullable(),
      before: z.unknown(),
      after: z.unknown(),
    }),
  ),
});
export type HrPolicyPreviewDto = z.infer<typeof hrPolicyPreviewSchema>;

export const hrPolicyParamsSchema = z.object({ type: hrPolicyTypeSchema });

export const saveHrPolicyBodySchema = z.object({
  effectiveFrom: ymd,
  /** Checked against the type's own schema by the API. */
  payload: z.unknown(),
  scope: hrScopeSchema.default({ level: 'ORG', ref: null }),
  note: z.string().trim().max(300).nullable().default(null),
});
export type SaveHrPolicyBodyDto = z.input<typeof saveHrPolicyBodySchema>;

export const deleteHrPolicyVersionQuerySchema = z.object({
  effectiveFrom: ymd,
  level: hrScopeLevelSchema.default('ORG'),
  ref: z.string().trim().max(64).optional(),
});

// ---- employee HR profile ----

export const EMPLOYEE_STATUSES = ['ACTIVE', 'NOTICE', 'EXITED'] as const;
export const GENDERS = ['FEMALE', 'MALE', 'OTHER'] as const;

const optText = (max: number) => z.string().trim().max(max).nullable();

/** An address in parts; the one-line text is made from them. */
export const addressPartsSchema = z.object({
  line1: z.string().trim().max(150).default(''),
  city: z.string().trim().max(60).default(''),
  state: z.string().trim().max(60).default(''),
  pin: z
    .string()
    .trim()
    .regex(/^(\d{6})?$/, 'PIN code is 6 digits')
    .default(''),
  landmark: z.string().trim().max(100).default(''),
});
export type AddressPartsDto = z.infer<typeof addressPartsSchema>;

/** One earlier job. */
export const previousJobSchema = z.object({
  employer: z.string().trim().min(1, 'Company name').max(120),
  role: z.string().trim().max(120).default(''),
  years: z.number().min(0).max(60).nullable().default(null),
});
export type PreviousJobDto = z.infer<typeof previousJobSchema>;

/** The address as one line, skipping blanks. */
export function addressLine(a: Partial<AddressPartsDto> | null | undefined): string | null {
  if (!a) return null;
  const parts = [a.line1, a.landmark ? `Near ${a.landmark}` : '', a.city, a.state, a.pin]
    .map((x) => (x ?? '').trim())
    .filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

export const employeeProfileSchema = z.object({
  userId: z.string(),
  employeeCode: optText(32),
  joiningDate: ymd.nullable(),
  probationEndsOn: ymd.nullable(),
  confirmedOn: ymd.nullable(),
  contractEndsOn: ymd.nullable(),
  /** Two-letter state code, for professional tax. */
  workState: stateCodeSchema.nullable(),
  gender: z.enum(GENDERS).nullable(),
  dateOfBirth: ymd.nullable(),
  pan: z
    .string()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'PAN looks like ABCDE1234F')
    .nullable(),
  uan: z
    .string()
    .regex(/^\d{12}$/, 'UAN is 12 digits')
    .nullable(),
  esiNumber: z
    .string()
    .regex(/^\d{10}$|^\d{17}$/, 'ESI number is 10 or 17 digits')
    .nullable(),
  bankAccountName: optText(100),
  bankAccountNumber: z
    .string()
    .regex(/^\d{6,20}$/, 'Account number is 6–20 digits')
    .nullable(),
  bankIfsc: z
    .string()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC looks like HDFC0001234')
    .nullable(),
  /** More about the person (onboarding step 1, 2). */
  alternateMobile: z
    .string()
    .regex(/^\d{10,15}$/, 'Digits only, 10 to 15')
    .nullable()
    .default(null),
  emergencyName: optText(100).default(null),
  emergencyMobile: z
    .string()
    .regex(/^\d{10,15}$/, 'Digits only, 10 to 15')
    .nullable()
    .default(null),
  email: z
    .string()
    .trim()
    .email('That email does not look right')
    .max(120)
    .nullable()
    .default(null),
  presentAddress: optText(300).default(null),
  presentAddressParts: addressPartsSchema.nullable().default(null),
  /** Permanent address is the same as the present one. */
  addressSame: z.boolean().default(false),
  permanentAddressParts: addressPartsSchema.nullable().default(null),
  permanentAddress: optText(300).default(null),
  qualification: optText(120).default(null),
  course: optText(120).default(null),
  passingYear: z.number().int().min(1950).max(2100).nullable().default(null),
  skills: optText(500).default(null),
  /** Earlier jobs, most recent first. The summary fields below follow it. */
  previousJobs: z.array(previousJobSchema).max(12).default([]),
  previousEmployer: optText(120).default(null),
  previousRole: optText(120).default(null),
  experienceYears: z.number().min(0).max(60).nullable().default(null),
  /** Who they report to (a staff member). */
  reportingManagerId: z.string().nullable().default(null),
  departmentId: z.string().nullable().default(null),
  /** Already a PF member at an earlier job? Decides whether the UAN is asked for. */
  pfMember: z.enum(['YES', 'NO']).nullable().default(null),
  status: z.enum(EMPLOYEE_STATUSES),
  /** Set by "start exit" (not by a profile edit). */
  resignedOn: ymd.nullable().default(null),
  lastWorkingDay: ymd.nullable().default(null),
  exitReason: z.string().nullable().default(null),
  noticeWaived: z.boolean().default(false),
  /** From the user account, for display. */
  employmentType: z.enum(EMPLOYMENT_TYPES),
  updatedAt: z.string().nullable(),
  updatedByName: z.string().nullable(),
});
export type EmployeeProfileDto = z.infer<typeof employeeProfileSchema>;

export const updateEmployeeProfileBodySchema = employeeProfileSchema
  .omit({
    userId: true,
    employmentType: true,
    updatedAt: true,
    updatedByName: true,
    status: true,
    resignedOn: true,
    lastWorkingDay: true,
    exitReason: true,
    noticeWaived: true,
  })
  .partial();
export type UpdateEmployeeProfileBodyDto = z.infer<typeof updateEmployeeProfileBodySchema>;

export const employeeProfileParamsSchema = z.object({ userId: z.string().regex(/^[a-f0-9]{24}$/) });

// ---- audit ----

export const hrAuditEntrySchema = z.object({
  id: z.string(),
  at: z.string(),
  actorId: z.string().nullable(),
  actorName: z.string().nullable(),
  entity: z.string(),
  entityId: z.string(),
  action: z.string(),
  before: z.unknown(),
  after: z.unknown(),
  note: z.string().nullable(),
});
export type HrAuditEntryDto = z.infer<typeof hrAuditEntrySchema>;

export const hrAuditQuerySchema = z.object({
  entity: z.string().max(40).optional(),
  entityId: z.string().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
