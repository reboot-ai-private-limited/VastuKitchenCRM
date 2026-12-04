import { z } from 'zod';

/** A department: a group of people under one head. It is not an access role. */
export const departmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The head's name, free text (they may not use the app). */
  head: z.string().nullable(),
  active: z.boolean(),
  employeeCount: z.number().int(),
});
export type DepartmentDto = z.infer<typeof departmentSchema>;

export const saveDepartmentBodySchema = z.object({
  name: z.string().trim().min(2).max(80),
  head: z.string().trim().max(80).nullable().default(null),
  active: z.boolean().default(true),
});
export type SaveDepartmentBodyDto = z.infer<typeof saveDepartmentBodySchema>;
export const departmentParamsSchema = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) });
