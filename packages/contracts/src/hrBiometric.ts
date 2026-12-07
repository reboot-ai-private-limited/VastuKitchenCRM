import { z } from 'zod';
import { stateCodeSchema } from './states.js';

/** Where people work: the office, the factory, client sites. */
export const WORK_LOCATION_TYPES = ['OFFICE', 'FACTORY', 'SITE'] as const;

export const workLocationSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(WORK_LOCATION_TYPES),
  /** The state it is in (professional tax follows it). */
  state: stateCodeSchema.nullable(),
  address: z.string().nullable(),
  active: z.boolean(),
  /** Machines placed here, and people working here. */
  deviceCount: z.number().int(),
  employeeCount: z.number().int(),
});
export type WorkLocationDto = z.infer<typeof workLocationSchema>;

export const saveWorkLocationBodySchema = z.object({
  name: z.string().trim().min(2).max(80),
  type: z.enum(WORK_LOCATION_TYPES),
  state: stateCodeSchema.nullable().default(null),
  address: z.string().trim().max(300).nullable().default(null),
  active: z.boolean().default(true),
});
export type SaveWorkLocationBodyDto = z.infer<typeof saveWorkLocationBodySchema>;
export const workLocationParamsSchema = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) });

// ---- biometric machines ----

export const biometricProviderSchema = z.object({
  /** Which service reads the machines. */
  provider: z.enum(['SALARYBOX', 'NONE']),
  /** False until its API key is set on the server. */
  configured: z.boolean(),
});
export type BiometricProviderDto = z.infer<typeof biometricProviderSchema>;

/** ONLINE: sent punches in the last day. STALE: older. UNKNOWN: never reported. */
export const DEVICE_STATUSES = ['ONLINE', 'STALE', 'UNKNOWN'] as const;

export const biometricDeviceSchema = z.object({
  id: z.string(),
  provider: z.string(),
  serial: z.string(),
  name: z.string().nullable(),
  model: z.string().nullable(),
  locationId: z.string().nullable(),
  locationName: z.string().nullable(),
  lastActive: z.string().nullable(),
  status: z.enum(DEVICE_STATUSES),
  /** People on the machine at the last sync; null before the first. */
  enrolledCount: z.number().int().nullable(),
  syncedAt: z.string().nullable(),
});
export type BiometricDeviceDto = z.infer<typeof biometricDeviceSchema>;

export const assignDeviceBodySchema = z.object({
  locationId: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .nullable(),
});
export type AssignDeviceBodyDto = z.infer<typeof assignDeviceBodySchema>;
export const deviceParamsSchema = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) });

export const syncDevicesResultSchema = z.object({
  found: z.number().int(),
  added: z.number().int(),
});
export type SyncDevicesResultDto = z.infer<typeof syncDevicesResultSchema>;

// ---- a person's place and machine ID ----

export const ENROL_RESULTS = ['added', 'failed', 'manual_add_needed', 'not_attempted'] as const;

export const employeeBiometricSchema = z.object({
  userId: z.string(),
  locationId: z.string().nullable(),
  locationName: z.string().nullable(),
  /** The ID the person has on the machine. */
  biometricId: z.string().nullable(),
  deviceId: z.string().nullable(),
  deviceName: z.string().nullable(),
  /** The person's record at the biometric service (needed to put them on a machine). */
  linked: z.boolean(),
  enrolledAt: z.string().nullable(),
});
export type EmployeeBiometricDto = z.infer<typeof employeeBiometricSchema>;

export const setEmployeeBiometricBodySchema = z.object({
  locationId: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .nullable()
    .optional(),
  /** Typed in when the machine could not be reached from here and the person was added by hand. */
  biometricId: z.string().trim().min(1).max(40).nullable().optional(),
});
export type SetEmployeeBiometricBodyDto = z.infer<typeof setEmployeeBiometricBodySchema>;

export const enrolBodySchema = z.object({ deviceId: z.string().regex(/^[a-f0-9]{24}$/) });
export type EnrolBodyDto = z.infer<typeof enrolBodySchema>;

export const enrolResultSchema = z.object({
  result: z.enum(ENROL_RESULTS),
  /** What to tell the person doing it. */
  message: z.string(),
  biometric: employeeBiometricSchema,
});
export type EnrolResultDto = z.infer<typeof enrolResultSchema>;

// ---- people at the biometric service, linked to ours or not ----

const objectId = z.string().regex(/^[a-f0-9]{24}$/);

export const providerPersonSchema = z.object({
  providerStaffId: z.string(),
  name: z.string(),
  /** Only the last four digits: the service hides the rest. */
  phoneLast4: z.string().nullable(),
  /** Their ID on this machine; null when they are not on it. */
  biometricId: z.string().nullable(),
  /** Our employee they are linked to, or null. */
  userId: z.string().nullable(),
  userName: z.string().nullable(),
  /** Unlinked employees with the same name or last four digits, best first. */
  suggestions: z.array(z.object({ userId: z.string(), name: z.string() })),
});
export type ProviderPersonDto = z.infer<typeof providerPersonSchema>;

/** Where a punch was made: this machine, another one, or the service's phone app. */
export const PUNCH_SOURCES = ['THIS_MACHINE', 'OTHER_MACHINE', 'APP'] as const;

export const devicePersonSchema = providerPersonSchema.extend({
  punches: z.array(
    z.object({
      at: z.string(),
      kind: z.enum(['IN', 'OUT', 'OTHER']),
      source: z.enum(PUNCH_SOURCES),
    }),
  ),
});
export type DevicePersonDto = z.infer<typeof devicePersonSchema>;

export const devicePeopleSchema = z.object({
  device: biometricDeviceSchema,
  date: z.string(),
  /** Everyone on the machine. */
  people: z.array(devicePersonSchema),
  /** Not on this machine, but punched that day from the phone app. */
  appOnly: z.array(devicePersonSchema),
});
export type DevicePeopleDto = z.infer<typeof devicePeopleSchema>;

export const devicePeopleQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const linkBiometricBodySchema = z.object({
  providerStaffId: z.string().trim().min(1).max(40),
  deviceId: objectId.nullable().default(null),
});
export type LinkBiometricBodyDto = z.input<typeof linkBiometricBodySchema>;

export const linkBiometricResultSchema = z.object({
  biometric: employeeBiometricSchema,
  /** Person-days brought into attendance; null when the import could not run. */
  imported: z.number().int().nullable(),
});
export type LinkBiometricResultDto = z.infer<typeof linkBiometricResultSchema>;

// ---- importing punches into attendance ----

const ymdLoose = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const syncPunchesBodySchema = z
  .object({ from: ymdLoose.optional(), to: ymdLoose.optional() })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: 'The start date must not be after the end date',
    path: ['from'],
  });
export type SyncPunchesBodyDto = z.infer<typeof syncPunchesBodySchema>;

export const unmappedPunchSchema = z.object({
  /** The person's ID at the biometric service. */
  providerStaffId: z.string(),
  name: z.string().nullable(),
  punches: z.number().int(),
});

export const punchSyncSchema = z.object({
  at: z.string(),
  from: z.string(),
  to: z.string(),
  /** Person-days written to attendance. */
  imported: z.number().int(),
  /** Days left alone because HR had set or corrected them. */
  skippedCorrected: z.number().int(),
  /** Days left alone because that payroll month is locked. */
  skippedLocked: z.number().int(),
  /** Punches from people not linked to anyone here. */
  unmapped: z.array(unmappedPunchSchema),
});
export type PunchSyncDto = z.infer<typeof punchSyncSchema>;

// ---- HR's corrections sent back to the service ----

export const PUNCH_PUSH_STATUSES = ['SENT', 'FAILED', 'NOT_SENT'] as const;

export const punchPushSchema = z.object({
  userId: z.string(),
  userName: z.string().nullable(),
  date: z.string(),
  status: z.enum(PUNCH_PUSH_STATUSES),
  reason: z.string().nullable(),
  at: z.string(),
});
export type PunchPushDto = z.infer<typeof punchPushSchema>;

export const punchPushParamsSchema = z.object({
  userId: z.string().regex(/^[a-f0-9]{24}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const writeBackSchema = z.object({
  /** Linked to a person at the biometric service. */
  linked: z.boolean(),
  /** Corrections are being sent (the Super admin's setting). */
  sending: z.boolean(),
});
export type WriteBackDto = z.infer<typeof writeBackSchema>;
