import { z } from 'zod';
import { roleSchema } from './auth.js';
import { phoneSchema } from './phone.js';

export { phoneSchema };

/* ── shared field schemas ─────────────────────────────────────────────────── */

/** bcrypt only reads the first 72 BYTES, so longer passwords are refused rather than truncated. */
export const passwordSchema = z
  .string()
  .min(8, 'At least 8 characters')
  .refine((v) => new TextEncoder().encode(v).length <= 72, 'At most 72 bytes');

export const ATTENDANCE_TYPES = ['GPS', 'BIOMETRIC'] as const;
export const attendanceTypeSchema = z.enum(ATTENDANCE_TYPES);
export type AttendanceType = z.infer<typeof attendanceTypeSchema>;

/** Salaried: monthly salary, prorated by days present. Contractual: paid by `payBasis`. */
export const EMPLOYMENT_TYPES = ['SALARIED', 'CONTRACTUAL'] as const;
export const employmentTypeSchema = z.enum(EMPLOYMENT_TYPES);
export type EmploymentType = z.infer<typeof employmentTypeSchema>;

/** Contractual pay: a daily rate × days present, or a fixed amount per month whatever the attendance. */
export const PAY_BASES = ['DAILY', 'MONTHLY'] as const;
export const payBasisSchema = z.enum(PAY_BASES);
export type PayBasis = z.infer<typeof payBasisSchema>;

/** A weekly-off rule: `SUN`, `SAT:1,3`, `SUN; SAT:1,3` (checked by the API). */
export const weeklyOffRuleSchema = z.string().trim().min(3).max(60);

/** Roles an account can have through the staff endpoints (customers are created separately). */
export const STAFF_ROLES = [
  'ADMIN',
  'HR',
  'SALES',
  'DESIGNER',
  'TECHNICIAN',
  'OFFICE',
  'ESTIMATION',
  'MEASUREMENT',
  'PRODUCTION',
  'FACTORY',
  'DISPATCH',
  'ACCOUNTS',
  'INSTALLATION',
] as const;
export const staffRoleSchema = z.enum(STAFF_ROLES);
export type StaffRole = z.infer<typeof staffRoleSchema>;

/** Which client is calling. Decides how the refresh token travels (cookie vs body). */
export const CLIENT_KINDS = ['web', 'mobile'] as const;
export const clientKindSchema = z.enum(CLIENT_KINDS);
export type ClientKind = z.infer<typeof clientKindSchema>;
export const CLIENT_HEADER = 'x-client';

/* ── auth ─────────────────────────────────────────────────────────────────── */

export const loginBodySchema = z.object({ phone: phoneSchema, password: z.string().min(1) });
export type LoginBodyDto = z.infer<typeof loginBodySchema>;

/** Step 1 of OTP sign-in: ask for a code to be sent to this phone. */
export const otpRequestBodySchema = z.object({ phone: phoneSchema });
export type OtpRequestBodyDto = z.infer<typeof otpRequestBodySchema>;

/** Step 2: the 6-digit code that arrived. */
export const otpVerifyBodySchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export type OtpVerifyBodyDto = z.infer<typeof otpVerifyBodySchema>;

/** Mobile only. A browser sends the refresh token as a cookie instead. */
export const refreshBodySchema = z.object({ refreshToken: z.string().min(1).optional() });
export type RefreshBodyDto = z.infer<typeof refreshBodySchema>;

export const logoutBodySchema = refreshBodySchema;

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});
export type ChangePasswordBodyDto = z.infer<typeof changePasswordBodySchema>;

/** Asks for the caller's own account to be deleted. Deactivates it at once; an Admin completes the erasure. */
export const deleteRequestBodySchema = z.object({ reason: z.string().trim().max(500).optional() });
export type DeleteRequestBodyDto = z.infer<typeof deleteRequestBodySchema>;
export const deleteRequestResponseSchema = z.object({ requested: z.literal(true) });
export type DeleteRequestResponseDto = z.infer<typeof deleteRequestResponseSchema>;

export const authTokensSchema = z.object({
  accessToken: z.string(),
  /** Present only for `X-Client: mobile`; a browser gets it as an httpOnly cookie. */
  refreshToken: z.string().optional(),
  /** Access-token lifetime in seconds. */
  expiresIn: z.number().int(),
});
export type AuthTokensDto = z.infer<typeof authTokensSchema>;

/* ── users ────────────────────────────────────────────────────────────────── */

export const userSchema = z.object({
  id: z.string(),
  name: z.string(),
  phone: phoneSchema,
  role: roleSchema,
  /** Team leader / department head (Sales leader, Design head…). On an ADMIN: Super admin. */
  isLead: z.boolean(),
  designation: z.string().nullable(),
  /** Null for customers. */
  attendanceType: attendanceTypeSchema.nullable(),
  /** Rupees. Present only for ADMIN and HR; omitted for everyone else. */
  fixedSalary: z.number().optional(),
  employmentType: employmentTypeSchema,
  /** Contractual only. */
  payBasis: payBasisSchema.nullable(),
  /** Rupees per day (contractual, daily). Present only for ADMIN and HR. */
  dailyRate: z.number().optional(),
  /** This person's own weekly off, or null for their role's / the company's. */
  weeklyOff: z.string().nullable(),
  active: z.boolean(),
  /** DRAFT while HR is still onboarding them: not live in attendance or payroll. */
  onboarding: z.literal('DRAFT').nullable(),
  /** False for staff tracked only by biometric: they cannot log in. */
  canLogin: z.boolean(),
  createdAt: z.string(),
});
export type UserDto = z.infer<typeof userSchema>;

export const loginResponseSchema = authTokensSchema.extend({ user: userSchema });
export type LoginResponseDto = z.infer<typeof loginResponseSchema>;

export const createUserBodySchema = z.object({
  name: z.string().trim().min(1),
  phone: phoneSchema,
  role: staffRoleSchema,
  isLead: z.boolean().default(false),
  /** Must match an ACTIVE entry in the designations master list. */
  designation: z.string().trim().min(1),
  attendanceType: attendanceTypeSchema,
  fixedSalary: z.number().min(0).default(0),
  employmentType: employmentTypeSchema.default('SALARIED'),
  payBasis: payBasisSchema.nullable().default(null),
  dailyRate: z.number().int().min(0).default(0),
  weeklyOff: weeklyOffRuleSchema.nullable().default(null),
  /** Omit for a user who needs no app login. */
  password: passwordSchema.optional(),
});
export type CreateUserBodyDto = z.infer<typeof createUserBodySchema>;

/** Step 1 of onboarding: just enough to hold a draft; the rest is filled in step by step. */
export const createDraftBodySchema = z.object({
  name: z.string().trim().min(1),
  phone: phoneSchema,
});
export type CreateDraftBodyDto = z.infer<typeof createDraftBodySchema>;

/**
 * A login-only account (an admin): no designation, pay or attendance, so
 * it never appears in attendance or payroll. Admin-only; the password is set by the admin.
 */
export const createAccountBodySchema = z.object({
  name: z.string().trim().min(1),
  phone: phoneSchema,
  role: z.literal('ADMIN'),
  isLead: z.boolean().default(false),
  password: passwordSchema,
});
export type CreateAccountBodyDto = z.infer<typeof createAccountBodySchema>;

export const updateUserBodySchema = z
  .object({
    name: z.string().trim().min(1),
    role: staffRoleSchema,
    isLead: z.boolean(),
    designation: z.string().trim().min(1),
    attendanceType: attendanceTypeSchema,
    fixedSalary: z.number().min(0),
    employmentType: employmentTypeSchema,
    payBasis: payBasisSchema.nullable(),
    dailyRate: z.number().int().min(0),
    weeklyOff: weeklyOffRuleSchema.nullable(),
    active: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateUserBodyDto = z.infer<typeof updateUserBodySchema>;

export const setUserPasswordBodySchema = z.object({ password: passwordSchema });
export type SetUserPasswordBodyDto = z.infer<typeof setUserPasswordBodySchema>;

export const userIdParamsSchema = z.object({ id: z.string().min(1) });

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().min(1).optional(),
  role: roleSchema.optional(),
  active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type ListUsersQueryDto = z.infer<typeof listUsersQuerySchema>;

/* ── designations (master data) ───────────────────────────────────────────── */

export const designationSchema = z.object({
  id: z.string(),
  name: z.string(),
  active: z.boolean(),
  /** The app access (role) people get when this designation is chosen; null until it is set. */
  role: staffRoleSchema.nullable(),
  /** How many people hold it now. */
  people: z.number().int(),
});
export type DesignationDto = z.infer<typeof designationSchema>;

export const createDesignationBodySchema = z.object({
  name: z.string().trim().min(1).max(60),
  role: staffRoleSchema,
});
export type CreateDesignationBodyDto = z.infer<typeof createDesignationBodySchema>;

export const updateDesignationBodySchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    active: z.boolean(),
    role: staffRoleSchema.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateDesignationBodyDto = z.infer<typeof updateDesignationBodySchema>;

/** Give everyone who holds the designation its role. `changed` is how many were different. */
export const applyDesignationRoleResultSchema = z.object({
  changed: z.number().int(),
  skipped: z.number().int(),
});
export type ApplyDesignationRoleResultDto = z.infer<typeof applyDesignationRoleResultSchema>;

export const listDesignationsQuerySchema = z.object({
  /** `true` also returns deactivated entries (admin screen). */
  includeInactive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

/* ── customers & invites ──────────────────────────────────────────────────── */

export const createCustomerBodySchema = z.object({
  name: z.string().trim().min(1),
  phone: phoneSchema,
});
export type CreateCustomerBodyDto = z.infer<typeof createCustomerBodySchema>;

export const customerInviteSchema = z.object({
  /** The one-time token; shown once, never stored in clear text. */
  token: z.string(),
  /** Ready-to-send link, built from the web app's base URL. */
  url: z.string(),
  expiresAt: z.string(),
});
export type CustomerInviteDto = z.infer<typeof customerInviteSchema>;

/** Omit `phone` for the customer's own number. Another number is saved as an extra login number. */
export const createCustomerInviteBodySchema = z.object({ phone: phoneSchema.optional() });

export const redeemInviteBodySchema = z.object({ token: z.string().min(1) });
export type RedeemInviteBodyDto = z.infer<typeof redeemInviteBodySchema>;

export const MAX_CUSTOMER_ADDITIONAL_PHONES = 5;

export const customerPhonesSchema = z.object({
  primaryPhone: z.string(),
  additionalPhones: z.array(z.string()),
});
export type CustomerPhonesDto = z.infer<typeof customerPhonesSchema>;

export const addCustomerPhoneBodySchema = z.object({ phone: phoneSchema });
export type AddCustomerPhoneBodyDto = z.infer<typeof addCustomerPhoneBodySchema>;

export const removeCustomerPhoneParamsSchema = z.object({
  id: z.string().min(1),
  phone: phoneSchema,
});
