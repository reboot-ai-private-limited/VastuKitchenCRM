import { z } from 'zod';

/** How new employee codes are made: a prefix and a running number, e.g. VK001, VK002. */
export const employeeCodeConfigSchema = z.object({
  /** Capital letters and digits, e.g. VK. */
  prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,8}$/, 'Up to 8 capital letters or digits'),
  /** Digits the number is padded to: 3 gives 001. */
  width: z.number().int().min(1).max(6),
});
export type EmployeeCodeConfigDto = z.infer<typeof employeeCodeConfigSchema>;

export const DEFAULT_EMPLOYEE_CODE_CONFIG: EmployeeCodeConfigDto = { prefix: 'VK', width: 3 };

export const nextEmployeeCodeSchema = z.object({ code: z.string() });
export type NextEmployeeCodeDto = z.infer<typeof nextEmployeeCodeSchema>;
