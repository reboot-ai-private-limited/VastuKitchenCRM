import {
  HR_POLICY_PAYLOAD_SCHEMAS,
  HR_POLICY_TYPES,
  MONTH_START_POLICY_TYPES,
  SIMPLE_POLICY_BASE_DATE,
  type EmployeeProfileDto,
  type HrAuditEntryDto,
  type HrPolicyExplainDto,
  type HrPolicyPreviewDto,
  type HrPolicyDto,
  type HrPolicyType,
  type HrPolicyVersionDto,
  type HrScopeDto,
  addressLine,
  type UpdateEmployeeProfileBodyDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { explainPolicy, resolvePolicy, samePayload, type PolicyVersion, type PolicySubject } from '../../engine/index.js';
import type { HrPolicyBaselines, HrPolicyDefinition, HrPolicyRegistry } from '../../domain/policy.registry.js';
import type {
  EmployeeProfile,
  EmployeeProfileRepositoryPort,
  HrAuditPort,
  LifecycleEventRepositoryPort,
  PayrollLockPort,
  HrPolicyRepositoryPort,
  PeopleNamesPort,
  StaffDirectoryPort,
  StoredPolicyVersion,
} from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';

/**
 * HR Settings: dated, scoped policies (ADR-0013). A change starts on a date and never rewrites
 * what came before; "reset to default" is itself a dated change back to the default.
 */

const scopeKey = (s: HrScopeDto): string => (s.ref === null ? s.level : `${s.level}:${s.ref}`);

function definition(registry: HrPolicyRegistry, type: HrPolicyType): HrPolicyDefinition<HrPolicyType> {
  return registry[type] as unknown as HrPolicyDefinition<HrPolicyType>;
}

/** Parses a payload with its type's schema and extra rules; throws a 400 naming what is wrong. */
export function parsePolicyPayload(registry: HrPolicyRegistry, type: HrPolicyType, payload: unknown): unknown {
  const parsed = HR_POLICY_PAYLOAD_SCHEMAS[type].safeParse(payload);
  if (!parsed.success) {
    throw AppError.badRequest(
      'Some values are not valid.',
      parsed.error.issues.map((i) => ({ path: ['payload', ...i.path], message: i.message })),
    );
  }
  const wrong = definition(registry, type).check?.(parsed.data as never) ?? null;
  if (wrong) throw AppError.badRequest(wrong, [{ path: ['payload'], message: wrong }]);
  return parsed.data;
}

export class ListHrPoliciesUseCase {
  constructor(
    private readonly repo: HrPolicyRepositoryPort,
    private readonly people: PeopleNamesPort,
    private readonly registry: HrPolicyRegistry,
    private readonly clock: BusinessClock,
    private readonly baselines: HrPolicyBaselines = {},
  ) {}

  async execute(only?: HrPolicyType): Promise<HrPolicyDto[]> {
    const all = await this.repo.listAll();
    const names = await this.people.names([
      ...new Set([
        ...all.map((v) => v.changedById),
        ...all.filter((v) => v.scope.level === 'EMPLOYEE').map((v) => v.scope.ref),
      ].filter((x): x is string => !!x)),
    ]);
    const today = this.clock.dateOf(this.clock.now());
    const toDto = (v: StoredPolicyVersion): HrPolicyVersionDto => ({
      scope: v.scope,
      refName: v.scope.level === 'EMPLOYEE' && v.scope.ref ? (names.get(v.scope.ref) ?? null) : v.scope.ref,
      effectiveFrom: v.effectiveFrom,
      payload: v.payload,
      note: v.note,
      changedById: v.changedById,
      changedByName: v.changedById ? (names.get(v.changedById) ?? null) : null,
      changedAt: v.changedAt.toISOString(),
    });

    const types = only ? [only] : [...HR_POLICY_TYPES];
    const baseline = new Map<HrPolicyType, unknown>();
    for (const t of types) {
      const get = this.baselines[t] as (() => Promise<unknown>) | undefined;
      if (get) baseline.set(t, await get());
    }
    return types.map((type) => {
      const def = { ...definition(this.registry, type), ...(baseline.has(type) ? { default: baseline.get(type) } : {}) };
      const versions = all.filter((v) => v.type === type);
      const org = versions.filter((v) => v.scope.level === 'ORG');
      const resolved = resolvePolicy(org as PolicyVersion<unknown>[], def.default, today);
      const current = resolved.version as StoredPolicyVersion | null;
      return {
        type,
        label: def.label,
        description: def.description,
        highImpact: def.highImpact,
        default: def.default,
        current: resolved.payload,
        isDefault: samePayload(resolved.payload, def.default),
        scopes: def.scopes,
        currentVersion: current ? toDto(current) : null,
        versions: [...versions]
          .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || scopeKey(a.scope).localeCompare(scopeKey(b.scope)))
          .map(toDto),
      };
    });
  }
}

export class SaveHrPolicyUseCase {
  constructor(
    private readonly repo: HrPolicyRepositoryPort,
    private readonly audit: HrAuditPort,
    private readonly registry: HrPolicyRegistry,
    private readonly clock: BusinessClock,
    private readonly list: ListHrPoliciesUseCase,
    private readonly lock: PayrollLockPort | null = null,
  ) {}

  /**
   * Shifts and weekly days off start on the first day of a month after this one, so months already
   * lived (and paid) keep the rule they had. The base date is allowed only for the very first save.
   */
  private async checkStart(type: HrPolicyType, effectiveFrom: string): Promise<void> {
    if (!(MONTH_START_POLICY_TYPES as readonly string[]).includes(type)) return;
    const nowMonth = this.clock.dateOf(this.clock.now()).slice(0, 7);
    if (effectiveFrom === SIMPLE_POLICY_BASE_DATE) {
      if ((await this.repo.list(type)).length === 0) return;
      throw AppError.badRequest('Pick a month after this one for the change to start from.');
    }
    if (!/^\d{4}-\d{2}-01$/.test(effectiveFrom))
      throw AppError.badRequest('A change starts on the first day of a month.');
    if (effectiveFrom.slice(0, 7) <= nowMonth)
      throw AppError.badRequest('A change can start from next month at the earliest; this and earlier months keep the old rule.');
    if (await this.lock?.isLocked(effectiveFrom.slice(0, 7)))
      throw AppError.badRequest('Payroll for that month is already finalized; pick a later month.');
  }

  async execute(
    actorId: string,
    type: HrPolicyType,
    body: { effectiveFrom: string; payload: unknown; scope: HrScopeDto; note: string | null },
    action: 'SET' | 'RESET' = 'SET',
  ): Promise<HrPolicyDto> {
    const payload = parsePolicyPayload(this.registry, type, body.payload);
    if (!definition(this.registry, type).scopes.includes(body.scope.level))
      throw AppError.badRequest(`${definition(this.registry, type).label} applies to the whole company; it cannot be set for a ${body.scope.level.toLowerCase().replace('_', ' ')}.`);
    if (action === 'SET') await this.checkStart(type, body.effectiveFrom);
    const existing = (await this.repo.list(type)).find(
      (v) => scopeKey(v.scope) === scopeKey(body.scope) && v.effectiveFrom === body.effectiveFrom,
    );
    const at = this.clock.now();
    await this.repo.upsert({
      type,
      scope: body.scope,
      effectiveFrom: body.effectiveFrom,
      payload,
      note: body.note,
      changedById: actorId,
      changedAt: at,
    });
    await this.audit.record({
      at,
      actorId,
      entity: `policy:${type}`,
      entityId: `${scopeKey(body.scope)}@${body.effectiveFrom}`,
      action,
      before: existing?.payload ?? null,
      after: payload,
      note: body.note,
    });
    return (await this.list.execute(type))[0]!;
  }
}

export class ResetHrPolicyUseCase {
  constructor(
    private readonly save: SaveHrPolicyUseCase,
    private readonly registry: HrPolicyRegistry,
    private readonly clock: BusinessClock,
    private readonly baselines: HrPolicyBaselines = {},
  ) {}

  /** Org-wide back to the default from today. Earlier dates keep what applied then. */
  async execute(actorId: string, type: HrPolicyType): Promise<HrPolicyDto> {
    const get = this.baselines[type] as (() => Promise<unknown>) | undefined;
    return this.save.execute(
      actorId,
      type,
      {
        effectiveFrom: this.clock.dateOf(this.clock.now()),
        payload: get ? await get() : definition(this.registry, type).default,
        scope: { level: 'ORG', ref: null },
        note: 'Reset to default',
      },
      'RESET',
    );
  }
}

export class DeleteHrPolicyVersionUseCase {
  constructor(
    private readonly repo: HrPolicyRepositoryPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
    private readonly list: ListHrPoliciesUseCase,
  ) {}

  /** Removes one dated version (a mistake, or a planned change called off). */
  async execute(actorId: string, type: HrPolicyType, scope: HrScopeDto, effectiveFrom: string): Promise<HrPolicyDto> {
    const existing = (await this.repo.list(type)).find(
      (v) => scopeKey(v.scope) === scopeKey(scope) && v.effectiveFrom === effectiveFrom,
    );
    if (!existing || !(await this.repo.remove(type, scope, effectiveFrom)))
      throw AppError.notFound('There is no change starting on that date.');
    await this.audit.record({
      at: this.clock.now(),
      actorId,
      entity: `policy:${type}`,
      entityId: `${scopeKey(scope)}@${effectiveFrom}`,
      action: 'DELETE',
      before: existing.payload,
      after: null,
      note: null,
    });
    return (await this.list.execute(type))[0]!;
  }
}

const subjectOf = (m: { id: string; role: string; employmentType: string }): PolicySubject => ({
  employeeId: m.id,
  role: m.role,
  employmentType: m.employmentType,
});

/** "Which rule applies to this person, and why", and "who would a new rule change". */
export class PolicyInsightUseCases {
  constructor(
    private readonly repo: HrPolicyRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly people: PeopleNamesPort,
    private readonly registry: HrPolicyRegistry,
    private readonly clock: BusinessClock,
    private readonly baselines: HrPolicyBaselines = {},
  ) {}

  private async fallback(type: HrPolicyType): Promise<unknown> {
    const get = this.baselines[type] as (() => Promise<unknown>) | undefined;
    return get ? get() : definition(this.registry, type).default;
  }

  async explain(type: HrPolicyType, userId: string, date?: string): Promise<HrPolicyExplainDto> {
    const person = await this.staff.one(userId);
    if (!person) throw AppError.notFound('No such staff member.');
    const on = date ?? this.clock.dateOf(this.clock.now());
    const versions = (await this.repo.list(type)) as Array<PolicyVersion<unknown> & StoredPolicyVersion>;
    const e = explainPolicy(versions as PolicyVersion<unknown>[], await this.fallback(type), on, subjectOf(person));
    const won = e.version as StoredPolicyVersion | null;
    const names = won?.changedById ? await this.people.names([won.changedById]) : new Map<string, string>();
    return {
      type,
      userId,
      name: person.name,
      date: on,
      value: e.payload,
      isDefault: !won,
      source: won ? { scope: won.scope, effectiveFrom: won.effectiveFrom, note: won.note, changedByName: won.changedById ? (names.get(won.changedById) ?? null) : null } : null,
      chain: e.chain,
    };
  }

  async preview(type: HrPolicyType, body: { effectiveFrom: string; payload: unknown; scope: HrScopeDto }): Promise<HrPolicyPreviewDto> {
    const def = definition(this.registry, type);
    if (!def.scopes.includes(body.scope.level)) throw AppError.badRequest(`${def.label} applies to the whole company.`);
    const payload = parsePolicyPayload(this.registry, type, body.payload);
    const versions = (await this.repo.list(type)) as PolicyVersion<unknown>[];
    const fallback = await this.fallback(type);
    const hypothetical: PolicyVersion<unknown> = { scope: body.scope, effectiveFrom: body.effectiveFrom, payload };
    const after = [
      ...versions.filter((v) => !(v.scope.level === body.scope.level && v.scope.ref === body.scope.ref && v.effectiveFrom === body.effectiveFrom)),
      hypothetical,
    ];
    const active = (await this.staff.all()).filter((s) => s.active);
    const changed: HrPolicyPreviewDto['changed'] = [];
    for (const s of active) {
      const who = subjectOf(s);
      const b = resolvePolicy(versions, fallback, body.effectiveFrom, who).payload;
      const a = resolvePolicy(after, fallback, body.effectiveFrom, who).payload;
      if (!samePayload(a, b)) changed.push({ userId: s.id, name: s.name, before: b, after: a });
    }
    return { effectiveFrom: body.effectiveFrom, considered: active.length, changed };
  }
}

/** A policy's payload for one person on one date, for other use cases (payroll, leave). */
export class HrPolicyReader {
  constructor(
    private readonly repo: HrPolicyRepositoryPort,
    private readonly registry: HrPolicyRegistry,
    private readonly baselines: HrPolicyBaselines = {},
  ) {}

  /** Every stored version of a type (for working out many dates for one person at once). */
  async versionsOf<T extends HrPolicyType>(type: T): Promise<Array<PolicyVersion<HrPolicyDefinition<T>['default']>>> {
    return (await this.repo.list(type)) as unknown as Array<PolicyVersion<HrPolicyDefinition<T>['default']>>;
  }

  async on<T extends HrPolicyType>(
    type: T,
    date: string,
    who: { employeeId?: string; role?: string; employmentType?: string } = {},
  ): Promise<HrPolicyDefinition<T>['default']> {
    const versions = (await this.repo.list(type)) as PolicyVersion<unknown>[];
    const get = this.baselines[type] as (() => Promise<unknown>) | undefined;
    const fallback = get ? await get() : (this.registry[type].default as unknown);
    return resolvePolicy(versions, fallback, date, who).payload as HrPolicyDefinition<T>['default'];
  }
}

// ---- employee HR profile ----

const EMPTY_PROFILE = (userId: string): EmployeeProfile => ({
  userId,
  employeeCode: null,
  joiningDate: null,
  probationEndsOn: null,
  confirmedOn: null,
  contractEndsOn: null,
  workState: null,
  gender: null,
  dateOfBirth: null,
  pan: null,
  uan: null,
  esiNumber: null,
  bankAccountName: null,
  bankAccountNumber: null,
  bankIfsc: null,
  alternateMobile: null,
  emergencyName: null,
  emergencyMobile: null,
  email: null,
  presentAddress: null,
  presentAddressParts: null,
  addressSame: false,
  permanentAddressParts: null,
  permanentAddress: null,
  qualification: null,
  course: null,
  passingYear: null,
  skills: null,
  previousJobs: [],
  previousEmployer: null,
  previousRole: null,
  experienceYears: null,
  reportingManagerId: null,
  departmentId: null,
  pfMember: null,
  overtime: { type: 'COMPANY' },
  status: 'ACTIVE',
  resignedOn: null,
  lastWorkingDay: null,
  exitReason: null,
  noticeWaived: false,
  updatedById: null,
  updatedAt: null,
});

/**
 * Probation of N months ends the day before the same date N months on: 15 Jan + 6 → 14 Jul.
 * When that month is too short (31 Aug + 6 → no 31 Feb) the anniversary is the 1st of the next
 * month, so probation ends on the last day of the short month (28 Feb).
 */
function addMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(d > lastDay ? lastDay : d - 1);
  return target.toISOString().slice(0, 10);
}

export class EmployeeProfileUseCases {
  constructor(
    private readonly profiles: EmployeeProfileRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly people: PeopleNamesPort,
    private readonly policies: HrPolicyReader,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
    private readonly events: LifecycleEventRepositoryPort | null = null,
  ) {}

  private async member(userId: string) {
    const m = await this.staff.one(userId);
    if (!m) throw AppError.notFound('No such staff member.');
    return m;
  }

  private async toDto(p: EmployeeProfile, employmentType: EmployeeProfileDto['employmentType']): Promise<EmployeeProfileDto> {
    const ids = [p.updatedById, p.reportingManagerId].filter((id): id is string => !!id);
    const names = ids.length ? await this.people.names(ids) : new Map<string, string>();
    const { updatedById, updatedAt, ...rest } = p;
    return {
      ...rest,
      employmentType,
      updatedAt: updatedAt ? updatedAt.toISOString() : null,
      reportingManagerName: p.reportingManagerId ? (names.get(p.reportingManagerId) ?? null) : null,
      updatedByName: updatedById ? (names.get(updatedById) ?? null) : null,
    };
  }

  async get(viewer: { id: string; canViewAll: boolean }, userId: string): Promise<EmployeeProfileDto> {
    if (!viewer.canViewAll && viewer.id !== userId) throw AppError.forbidden();
    const m = await this.member(userId);
    return this.toDto((await this.profiles.find(userId)) ?? EMPTY_PROFILE(userId), m.employmentType);
  }

  async update(actorId: string, userId: string, body: UpdateEmployeeProfileBodyDto): Promise<EmployeeProfileDto> {
    const m = await this.member(userId);
    const before = (await this.profiles.find(userId)) ?? EMPTY_PROFILE(userId);
    // Completed employee details are reopened by Admin. Drafts and operational pay rules
    // use their own workflows and do not need reopening.
    if (m.detailsOpen === false && Object.keys(body).some((key) => [
      'employeeCode', 'joiningDate', 'workState', 'gender', 'dateOfBirth', 'alternateMobile',
      'emergencyName', 'emergencyMobile', 'email', 'presentAddress', 'presentAddressParts',
      'addressSame', 'permanentAddress', 'permanentAddressParts', 'qualification', 'course',
      'passingYear', 'skills', 'previousJobs', 'previousEmployer', 'previousRole', 'experienceYears',
      'contractEndsOn', 'departmentId', 'reportingManagerId',
    ].includes(key))) throw AppError.conflict('An Admin must reopen employee details first.');
    const next: EmployeeProfile = { ...before };
    for (const [k, v] of Object.entries(body)) if (v !== undefined) (next as unknown as Record<string, unknown>)[k] = v;

    // Overtime: only a custom setting keeps a rate.
    if (body.overtime !== undefined) {
      if (m.role === 'WORKER' && body.overtime.type !== 'CUSTOM')
        throw AppError.badRequest('Workers require a manual hourly overtime rate.');
      if (body.overtime.type === 'CUSTOM') {
        if (!(body.overtime.ratePerHour && body.overtime.ratePerHour > 0))
          throw AppError.badRequest('Enter the overtime rate for this person.', [{ path: ['overtime', 'ratePerHour'], message: 'Required' }]);
        next.overtime = {
          type: 'CUSTOM',
          ratePerHour: body.overtime.ratePerHour,
          ...(body.overtime.graceMinutes !== undefined ? { graceMinutes: body.overtime.graceMinutes } : {}),
          ...(body.overtime.stepMinutes !== undefined ? { stepMinutes: body.overtime.stepMinutes } : {}),
        };
      } else next.overtime = { type: body.overtime.type };
    }

    // The one-line addresses and the earlier-job summary follow the parts that were typed.
    if (body.presentAddressParts !== undefined) next.presentAddress = addressLine(next.presentAddressParts);
    if (next.addressSame) next.permanentAddressParts = next.presentAddressParts;
    if (body.permanentAddressParts !== undefined || body.addressSame !== undefined || body.presentAddressParts !== undefined)
      next.permanentAddress = addressLine(next.permanentAddressParts);
    if (body.previousJobs !== undefined) {
      const jobs = next.previousJobs;
      next.previousEmployer = jobs[0]?.employer ?? null;
      next.previousRole = jobs[0]?.role || null;
      const known = jobs.filter((j) => j.years !== null);
      next.experienceYears = known.length ? Math.round(known.reduce((n, j) => n + (j.years ?? 0), 0) * 10) / 10 : null;
    }

    if (next.employeeCode) {
      const clash = await this.profiles.findByCode(next.employeeCode);
      if (clash && clash.userId !== userId) throw AppError.conflict(`Employee code ${next.employeeCode} is already used.`);
    }
    let completedOld: string | null = null;
    // A joining date sets the probation end from the policy, unless one was given or already set.
    if (!before.joiningDate && next.joiningDate && body.probationEndsOn === undefined && !before.probationEndsOn && !next.confirmedOn) {
      const policy = await this.policies.on('probation', next.joiningDate, {
        employeeId: userId,
        role: m.role,
        employmentType: m.employmentType,
      });
      next.probationEndsOn = policy.months > 0 ? addMonths(next.joiningDate, policy.months) : null;
      // Someone who joined long ago (an old record being added) is not "overdue": their probation is
      // over, so it is saved as completed on its end date. Send `probationEndsOn: null` for none at all.
      if (next.probationEndsOn && next.probationEndsOn < this.clock.dateOf(this.clock.now())) {
        next.confirmedOn = next.probationEndsOn;
        completedOld = next.probationEndsOn;
      }
    }
    if (next.probationEndsOn && next.joiningDate && next.probationEndsOn < next.joiningDate)
      throw AppError.badRequest('Probation cannot end before the joining date.', [
        { path: ['probationEndsOn'], message: 'Before the joining date' },
      ]);
    if (next.contractEndsOn && next.joiningDate && next.contractEndsOn < next.joiningDate)
      throw AppError.badRequest('The contract cannot end before the joining date.', [
        { path: ['contractEndsOn'], message: 'Before the joining date' },
      ]);

    const at = this.clock.now();
    next.updatedById = actorId;
    next.updatedAt = at;
    await this.profiles.save(next);
    if (completedOld && this.events)
      await this.events.add({ userId, type: 'PROBATION_CONFIRMED', date: completedOld, note: 'Joined before the system: the probation period was already over', byId: actorId, at });

    const changed = Object.fromEntries(
      Object.keys(body).filter((k) => (before as unknown as Record<string, unknown>)[k] !== (next as unknown as Record<string, unknown>)[k])
        .map((k) => [k, true]),
    );
    if (Object.keys(changed).length || next.probationEndsOn !== before.probationEndsOn) {
      const pick = (p: EmployeeProfile) =>
        Object.fromEntries(
          [...Object.keys(changed), 'probationEndsOn'].map((k) => [k, maskSensitive(k, (p as unknown as Record<string, unknown>)[k])]),
        );
      await this.audit.record({
        at,
        actorId,
        entity: 'employeeProfile',
        entityId: userId,
        action: 'UPDATE',
        before: pick(before),
        after: pick(next),
        note: null,
      });
    }
    return this.toDto(next, m.employmentType);
  }
}

/** The audit keeps that a bank account or PAN changed, not the full number. */
function maskSensitive(key: string, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (key === 'bankAccountNumber' || key === 'pan' || key === 'uan' || key === 'esiNumber')
    return value.length > 4 ? `••••${value.slice(-4)}` : value;
  return value;
}

export { addMonths as probationEndFrom };

// ---- audit ----

export class ListHrAuditUseCase {
  constructor(
    private readonly audit: HrAuditPort,
    private readonly people: PeopleNamesPort,
  ) {}

  async execute(filter: { entity?: string | undefined; entityId?: string | undefined; limit: number }): Promise<HrAuditEntryDto[]> {
    const rows = await this.audit.list(filter);
    const names = await this.people.names([...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))]);
    return rows.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      actorId: r.actorId,
      actorName: r.actorId ? (names.get(r.actorId) ?? null) : null,
      entity: r.entity,
      entityId: r.entityId,
      action: r.action,
      before: r.before,
      after: r.after,
      note: r.note,
    }));
  }
}
