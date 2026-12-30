import { z } from 'zod';

/**
 * Role vocabulary. Lives here (not in the `identity` module) because shared HTTP middleware needs
 * it for role-gating and `shared/` may not import a module.
 */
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
  'WORKER',
  'FACTORY',
  'DISPATCH',
  'ACCOUNTS',
  'INSTALLATION',
  'PROJECT_ENGINEER',
  'INVENTORY_MANAGER',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export const ROLE_NAMES = [...STAFF_ROLES, 'CUSTOMER'] as const;
export const roleSchema = z.enum(ROLE_NAMES);
export type RoleName = z.infer<typeof roleSchema>;

/** CRM role labels also provide the default employee designation. */
export const ROLE_LABELS: Record<RoleName, string> = {
  ADMIN: 'Admin',
  HR: 'HR',
  SALES: 'Sales',
  DESIGNER: 'Designer',
  TECHNICIAN: 'Technician',
  OFFICE: 'Back office / Purchase',
  ESTIMATION: 'Estimation',
  MEASUREMENT: 'Measurement',
  PRODUCTION: 'Production',
  WORKER: 'Worker',
  FACTORY: 'Factory GM',
  DISPATCH: 'Dispatch',
  ACCOUNTS: 'Accounts',
  INSTALLATION: 'Installation',
  PROJECT_ENGINEER: 'Project Engineer',
  INVENTORY_MANAGER: 'Inventory Manager',
  CUSTOMER: 'Customer',
};
export const roleLabel = (role: string): string => ROLE_LABELS[role as RoleName] ?? role;

/** The stateless access-token payload — everything a request-time authorization check needs. */
export const accessTokenPayloadSchema = z.object({
  /** `User.id`. */
  sub: z.string(),
  role: roleSchema,
  /** Team leader / department head. On an ADMIN it means Super admin. Absent = false. */
  lead: z.boolean().optional(),
  iat: z.number(),
  issuedAtMs: z.number().int().optional(),
  exp: z.number(),
});
export type AccessTokenPayload = z.infer<typeof accessTokenPayloadSchema>;
