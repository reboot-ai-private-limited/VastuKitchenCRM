import { z } from 'zod';
import { STAFF_ROLES } from './identity.js';

/** A department: a group of people. It is not an access role. */
export const departmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  active: z.boolean(),
  employeeCount: z.number().int(),
  /** Roles whose people are put in this department when they are onboarded. */
  roles: z.array(z.enum(STAFF_ROLES)),
});
export type DepartmentDto = z.infer<typeof departmentSchema>;

export const saveDepartmentBodySchema = z.object({
  name: z.string().trim().min(2).max(80),
  active: z.boolean().default(true),
  roles: z.array(z.enum(STAFF_ROLES)).default([]),
});
export type SaveDepartmentBodyDto = z.infer<typeof saveDepartmentBodySchema>;
export const departmentParamsSchema = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) });
