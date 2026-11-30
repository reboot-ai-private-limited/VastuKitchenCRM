import { STAFF_ROLES, type WeeklyOffRulesDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { parseWeeklyOff } from '@/shared/time/weeklyOff.js';
import type { HrSettingsPort } from '../../domain/ports.js';

/**
 * Weekly off per role (e.g. the factory works Sundays and is off on Mondays). Whose rule applies:
 * a person's own, else their role's, else the company's (Settings).
 */
export class WeeklyOffRulesUseCases {
  constructor(private readonly settings: HrSettingsPort) {}

  async get(): Promise<WeeklyOffRulesDto> {
    const [company, byRole] = await Promise.all([
      this.settings.weeklyOff(),
      this.settings.roleWeeklyOff(),
    ]);
    return {
      company,
      byRole: Object.fromEntries(STAFF_ROLES.map((r) => [r, byRole[r] ?? null])),
    };
  }

  async save(byRole: Record<string, string | null>): Promise<WeeklyOffRulesDto> {
    const clean: Record<string, string | null> = {};
    const problems: Array<{ path: string[]; message: string }> = [];
    for (const role of STAFF_ROLES) {
      const rule = byRole[role]?.trim() || null;
      if (rule) {
        const parsed = parseWeeklyOff(rule);
        if (!parsed.ok) problems.push({ path: ['byRole', role], message: parsed.problem });
      }
      clean[role] = rule ? rule.toUpperCase() : null;
    }
    if (problems.length > 0)
      throw AppError.badRequest(
        'Some weekly offs are not valid. Examples: SUN, MON, SAT:1,3',
        problems,
      );
    await this.settings.saveRoleWeeklyOff(clean);
    return this.get();
  }
}
