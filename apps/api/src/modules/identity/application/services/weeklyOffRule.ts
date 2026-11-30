import { AppError } from '@/shared/errors/AppError.js';
import { parseWeeklyOff } from '@/shared/time/weeklyOff.js';

/** A personal weekly-off rule must read like the company one (`SUN`, `SAT:1,3`…); null = default. */
export function checkWeeklyOff(rule: string | null | undefined): string | null {
  if (rule === null || rule === undefined || rule.trim() === '') return null;
  const parsed = parseWeeklyOff(rule);
  if (!parsed.ok) {
    throw AppError.badRequest(
      'That weekly off is not valid. Examples: SUN, SAT:1,3, SUN; SAT:2,4',
      [{ path: ['weeklyOff'], message: parsed.problem }],
    );
  }
  return rule.trim().toUpperCase();
}
