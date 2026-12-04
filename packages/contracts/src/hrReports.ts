import { z } from 'zod';

/** The employee register: one row per person with their employment and exit details. */
export const employeeRegisterSchema = z.object({
  rows: z.array(
    z.object({
      userId: z.string(),
      employeeCode: z.string().nullable(),
      name: z.string(),
      phone: z.string().nullable(),
      department: z.string().nullable(),
      designation: z.string().nullable(),
      role: z.string(),
      employmentType: z.string(),
      joiningDate: z.string().nullable(),
      confirmedOn: z.string().nullable(),
      workState: z.string().nullable(),
      reportingManager: z.string().nullable(),
      status: z.enum(['ACTIVE', 'NOTICE', 'EXITED']),
      lastWorkingDay: z.string().nullable(),
      active: z.boolean(),
    }),
  ),
});
export type EmployeeRegisterDto = z.infer<typeof employeeRegisterSchema>;
