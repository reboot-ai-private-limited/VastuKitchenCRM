import type { EmployeeCodeConfigDto } from '@vastu/contracts';

/** The first few codes a format makes: VK001, VK002, VK003. */
export const exampleCodes = (c: EmployeeCodeConfigDto, n: number): string[] =>
  Array.from({ length: n }, (_, i) => `${c.prefix}${String(i + 1).padStart(c.width, '0')}`);
