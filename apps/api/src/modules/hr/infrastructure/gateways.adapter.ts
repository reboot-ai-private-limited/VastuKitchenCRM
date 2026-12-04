import { WeeklyOffRulesModel } from './weeklyOffRules.schema.js';
import { HolidayModel } from './holiday.schema.js';
import { DEFAULT_TENANT, EmployeeProfileModel, HrPolicyModel } from './hrSettings.schemas.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { Holiday, HrSettingsPort, OnboardingDirectoryPort, PeopleNamesPort, StaffDirectoryPort, StaffRecord } from '../domain/ports.js';

/** HR's only doors into the other modules: their public contracts. */

export class IdentityStaffDirectory implements StaffDirectoryPort {
  constructor(private readonly identity: IdentityPublicContract) {}

  all(): Promise<StaffRecord[]> {
    return this.identity.getStaff();
  }

  async one(userId: string): Promise<StaffRecord | null> {
    const staff = (await this.identity.getStaff()).find((s) => s.id === userId);
    if (staff) return staff;
    const d = (await this.identity.getDrafts()).find((x) => x.id === userId);
    return d
      ? {
          id: d.id,
          name: d.name,
          phone: d.phone,
          role: d.role,
          designation: d.designation,
          attendanceType: d.attendanceType,
          fixedSalary: d.fixedSalary,
          employmentType: d.employmentType,
          payBasis: d.payBasis,
          dailyRate: d.dailyRate,
          weeklyOff: null,
          active: false,
        }
      : null;
  }
}

export class IdentityOnboardingDirectory implements OnboardingDirectoryPort {
  constructor(private readonly identity: IdentityPublicContract) {}

  drafts() {
    return this.identity.getDrafts();
  }

  finish(userId: string) {
    return this.identity.finishOnboarding(userId);
  }

  discard(userId: string) {
    return this.identity.discardDraft(userId);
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

  async weeklyOffVersions() {
    const rows = await HrPolicyModel.find({ tenantId: DEFAULT_TENANT, type: 'weeklyOff' }).lean();
    return rows.map((d) => ({
      scope: { level: d.scopeLevel, ref: d.scopeLevel === 'ORG' ? null : d.scopeRef },
      effectiveFrom: d.effectiveFrom,
      payload: d.payload as { rule: string },
    }));
  }

  async holidays(): Promise<Holiday[]> {
    return (await HolidayModel.find({ tenantId: DEFAULT_TENANT }).lean()).map((h) => ({
      id: h._id.toString(),
      date: h.date,
      name: h.name,
      states: h.states,
      optional: h.optional,
    }));
  }

  async workStates(): Promise<Map<string, string>> {
    const rows = await EmployeeProfileModel.find({ tenantId: DEFAULT_TENANT, workState: { $type: 'string' } }, { userId: 1, workState: 1 }).lean();
    return new Map(rows.map((r) => [r.userId.toString(), r.workState!]));
  }
}

export class IdentityPeopleNames implements PeopleNamesPort {
  constructor(private readonly identity: IdentityPublicContract) {}

  async names(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    return new Map((await this.identity.getUserSummaries(ids)).map((u) => [u.id, u.name]));
  }
}
