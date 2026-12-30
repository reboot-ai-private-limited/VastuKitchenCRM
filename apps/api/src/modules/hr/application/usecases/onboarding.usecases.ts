import type { OnboardingDraftDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type {
  DraftRecord,
  EmployeeProfileRepositoryPort,
  HrAuditPort,
  HrPolicyRepositoryPort,
  OnboardingDirectoryPort,
  SalaryRevisionRepositoryPort,
} from '../../domain/ports.js';

/** A count of a draft's uploaded documents, supplied by the documents module of HR. */
export type DocumentCounter = (userId: string) => Promise<number>;

/**
 * Onboarding: a person starts as a draft (invisible to attendance and payroll) and goes live when
 * the must-haves are in. What is done is worked out from the data, never stored separately.
 */
export class OnboardingUseCases {
  constructor(
    private readonly directory: OnboardingDirectoryPort,
    private readonly profiles: EmployeeProfileRepositoryPort,
    private readonly revisions: SalaryRevisionRepositoryPort,
    private readonly policies: HrPolicyRepositoryPort,
    private readonly audit: HrAuditPort,
    private readonly clock: { now(): Date },
    private readonly documentCount: DocumentCounter = async () => 0,
    private readonly forgetDocuments: (userId: string) => Promise<void> = async () => undefined,
    /** Required documents still short of images, in plain words. */
    private readonly documentsMissing: (userId: string) => Promise<string[]> = async () => [],
  ) {}

  private async progress(d: DraftRecord): Promise<OnboardingDraftDto> {
    const [profile, revs, documents, docsMissing] = await Promise.all([this.profiles.find(d.id), this.revisions.forUser(d.id), this.documentCount(d.id), this.documentsMissing(d.id)]);
    const jobDone = !!d.role && !!profile?.joiningDate;
    const payDone =
      d.employmentType === 'SALARIED' ? revs.length > 0 : d.payBasis === 'MONTHLY' ? d.fixedSalary > 0 : d.dailyRate > 0;
    const missing: string[] = [];
    if (!d.role) missing.push('Choose a role (step 3).');
    if (!profile?.joiningDate) missing.push('Add the joining date (step 3).');
    if (!payDone)
      missing.push(
        d.employmentType === 'SALARIED' ? 'Set the salary (step 5).' : d.payBasis === 'MONTHLY' ? 'Set the monthly amount (step 5).' : 'Set the daily rate (step 5).',
      );
    if (d.role === 'WORKER' && d.payBasis === 'DAILY' &&
      (profile?.paidWeeklyOffs === undefined || profile.paidHolidays === undefined))
      missing.push('Choose how weekly offs and holidays are paid (step 5).');
    if (d.role === 'WORKER' && (profile?.overtime?.type !== 'CUSTOM' || !profile.overtime.ratePerHour))
      missing.push('Enter the worker’s hourly overtime rate (step 5).');
    missing.push(...docsMissing);
    return { userId: d.id, name: d.name, phone: d.phone, createdAt: d.createdAt.toISOString(), jobDone, documents, payDone, canLogin: d.canLogin, missing };
  }

  async list(): Promise<OnboardingDraftDto[]> {
    return Promise.all((await this.directory.drafts()).map((d) => this.progress(d)));
  }

  private async draft(userId: string): Promise<DraftRecord> {
    const d = (await this.directory.drafts()).find((x) => x.id === userId);
    if (!d) throw AppError.notFound('No such draft. They may already be onboarded.');
    return d;
  }

  async get(userId: string): Promise<OnboardingDraftDto> {
    return this.progress(await this.draft(userId));
  }

  /** Goes live: from now on they are in attendance and payroll. */
  async complete(actorId: string, userId: string): Promise<OnboardingDraftDto> {
    const p = await this.get(userId);
    if (p.missing.length) throw AppError.badRequest(`Not ready yet. ${p.missing.join(' ')}`);
    if (!(await this.directory.finish(userId))) throw AppError.conflict('They are already onboarded.');
    await this.audit.record({
      at: this.clock.now(),
      actorId,
      entity: 'onboarding',
      entityId: userId,
      action: 'ONBOARDED',
      before: null,
      after: { name: p.name },
      note: null,
    });
    return p;
  }

  /** Corrects a draft's mobile number (it is their login). Only while they are still a draft. */
  async changePhone(actorId: string, userId: string, phone: string): Promise<OnboardingDraftDto> {
    const d = await this.draft(userId);
    if (!/^\d{10}$/.test(phone)) throw AppError.badRequest('Enter a 10-digit mobile number.');
    if (d.phone !== phone) {
      if (!(await this.directory.setPhone(userId, phone))) throw AppError.conflict('They are already onboarded.');
      await this.audit.record({
        at: this.clock.now(),
        actorId,
        entity: 'onboarding',
        entityId: userId,
        action: 'PHONE_CHANGED',
        before: { phone: d.phone },
        after: { phone },
        note: null,
      });
    }
    return this.get(userId);
  }

  /** Throws a draft away with everything HR saved for it. Real people are never removed here. */
  async discard(actorId: string, userId: string): Promise<void> {
    const d = await this.draft(userId);
    for (const r of await this.revisions.forUser(userId)) await this.revisions.remove(userId, r.id);
    for (const v of await this.policies.listAll()) {
      if (v.scope.level === 'EMPLOYEE' && v.scope.ref === userId) await this.policies.remove(v.type, v.scope, v.effectiveFrom);
    }
    await this.profiles.remove(userId);
    await this.forgetDocuments(userId);
    if (!(await this.directory.discard(userId))) throw AppError.conflict('They are already onboarded.');
    await this.audit.record({
      at: this.clock.now(),
      actorId,
      entity: 'onboarding',
      entityId: userId,
      action: 'DISCARDED',
      before: { name: d.name, phone: d.phone },
      after: null,
      note: null,
    });
  }
}
