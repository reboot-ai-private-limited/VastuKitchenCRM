import { WeeklyOffRulesModel } from './weeklyOffRules.schema.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { HrSettingsPort, PeopleNamesPort, StaffDirectoryPort, StaffRecord } from '../domain/ports.js';

/** HR's only doors into the other modules: their public contracts. */

export class IdentityStaffDirectory implements StaffDirectoryPort {
  constructor(private readonly identity: IdentityPublicContract) {}

  all(): Promise<StaffRecord[]> {
    return this.identity.getStaff();
  }
}

export class SettingsGateway implements HrSettingsPort {
  constructor(private readonly settings: SettingsPublicContract) {}

  weeklyOff(): Promise<string> {
    return this.settings.get('hr.weeklyOff');
  }

  async roleWeeklyOff(): Promise<Record<string, string | null>> {
    return (await WeeklyOffRulesModel.findOne({ key: 'roles' }).lean())?.byRole ?? {};
  }

  async saveRoleWeeklyOff(byRole: Record<string, string | null>): Promise<void> {
    await WeeklyOffRulesModel.updateOne({ key: 'roles' }, { $set: { byRole } }, { upsert: true });
  }
}

export class IdentityPeopleNames implements PeopleNamesPort {
  constructor(private readonly identity: IdentityPublicContract) {}

  async names(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    return new Map((await this.identity.getUserSummaries(ids)).map((u) => [u.id, u.name]));
  }
}
