import { z } from 'zod';
import { roleSchema } from './auth.js';
import { CLIENT_KINDS } from './identity.js';
import { paginatedSchema } from './pagination.js';

/** Sent by the apps so a sign-in can say which handset it came from. */
export const DEVICE_ID_HEADER = 'x-device-id';
/** URI-encoded: header values must be ASCII. */
export const DEVICE_NAME_HEADER = 'x-device-name';
export const OS_VERSION_HEADER = 'x-os-version';

export const SIGN_IN_METHODS = ['PASSWORD', 'OTP', 'INVITE'] as const;
export const SIGN_IN_KINDS = ['customer', 'staff'] as const;
export type SignInKind = (typeof SIGN_IN_KINDS)[number];

/** NEVER means not since sign-ins started being recorded. */
export const ACCESS_STATUSES = ['NO_LOGIN', 'NEVER', 'WEB', 'APP', 'BOTH'] as const;
export type AccessStatus = (typeof ACCESS_STATUSES)[number];

export const SIGN_IN_FILTERS = ['all', 'never', 'web_only', 'app', 'inactive'] as const;
export type SignInFilter = (typeof SIGN_IN_FILTERS)[number];
export const INACTIVE_AFTER_DAYS = 30;

export const signInDeviceSchema = z.object({
  id: z.string(),
  /** Null when it was not captured (a session from before recording began). */
  phone: z.string().nullable(),
  client: z.enum(CLIENT_KINDS),
  method: z.enum(SIGN_IN_METHODS).nullable(),
  platform: z.string().nullable(),
  osVersion: z.string().nullable(),
  deviceName: z.string().nullable(),
  browser: z.string().nullable(),
  appVersion: z.string().nullable(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  signInCount: z.number().int(),
});
export type SignInDeviceDto = z.infer<typeof signInDeviceSchema>;

export const userAccessSchema = z.object({
  userId: z.string(),
  name: z.string(),
  role: roleSchema,
  status: z.enum(ACCESS_STATUSES),
  numbers: z.array(
    z.object({
      phone: z.string(),
      primary: z.boolean(),
      web: z.boolean(),
      app: z.boolean(),
      lastSeenAt: z.string().nullable(),
    }),
  ),
  devices: z.array(signInDeviceSchema),
  lastSeenAt: z.string().nullable(),
});
export type UserAccessDto = z.infer<typeof userAccessSchema>;

export const signInRowSchema = userAccessSchema.omit({ devices: true }).extend({
  deviceCount: z.number().int(),
});
export type SignInRowDto = z.infer<typeof signInRowSchema>;

export const listSignInsQuerySchema = z.object({
  kind: z.enum(SIGN_IN_KINDS),
  filter: z.enum(SIGN_IN_FILTERS).default('all'),
  search: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListSignInsQueryDto = z.infer<typeof listSignInsQuerySchema>;

export const signInPageSchema = paginatedSchema(signInRowSchema).extend({
  counts: z.record(z.enum(SIGN_IN_FILTERS), z.number().int()),
});
export type SignInPageDto = z.infer<typeof signInPageSchema>;
