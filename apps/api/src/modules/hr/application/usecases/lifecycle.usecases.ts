import { loginCutoff, scheduledCutoff } from '../../domain/loginCutoff.js';
import type { LifecycleAlertDto, PersonLifecycleDto, TransferDepartmentBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type {
  DepartmentRepositoryPort,
  EmployeeProfile,
  EmployeeProfileRepositoryPort,
  HrAuditPort,
  LifecycleEvent,
  LifecycleEventRepositoryPort,
  PeopleNamesPort,
  SettlementHooks,
  StaffAccessPort,
  StaffDirectoryPort,
  StaffRecord,
} from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';
import type { HrPolicyReader } from './hrSettings.usecases.js';

/**
 * Probation, contracts and leaving (ADR-0013, Phase 5). Every step is a dated event on the
 * person's timeline; the HR profile holds the current state.
 */

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export interface SettlementLookup {
  settledEmployees(): Promise<Set<string>>;
  settlementOf(userId: string): Promise<string | null>;
}

export class LifecycleUseCases {
  constructor(
    private readonly profiles: EmployeeProfileRepositoryPort,
    private readonly events: LifecycleEventRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly policies: HrPolicyReader,
    private readonly people: PeopleNamesPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
    private readonly settlements: SettlementLookup,
    private readonly departments: Pick<DepartmentRepositoryPort, 'list'>,
    private readonly changes?: Pick<import('@/shared/events/appEvents.js').EventBus, 'emit'>,
  ) {}

  private today() {
    return this.clock.dateOf(this.clock.now());
  }

  private async load(userId: string): Promise<{ person: StaffRecord; profile: EmployeeProfile }> {
    const person = (await this.staff.all()).find((s) => s.id === userId);
    if (!person) throw AppError.notFound('No such staff member.');
    const profile = await this.profiles.find(userId);
    if (!profile) throw AppError.badRequest('Fill in their HR profile (joining date) first.');
    return { person, profile };
  }

  private async noticeDays(person: StaffRecord, profile: EmployeeProfile, on: string): Promise<number> {
    const p = (await this.policies.on('probation', on, { employeeId: person.id, role: person.role, employmentType: person.employmentType })) as { noticeDays: number };
    return p.noticeDays;
  }

  private async record(actorId: string, profile: EmployeeProfile, e: Omit<LifecycleEvent, 'userId' | 'byId' | 'at'>, before: Partial<EmployeeProfile>) {
    const at = this.clock.now();
    await this.profiles.save({ ...profile, updatedById: actorId, updatedAt: at });
    await this.events.add({ ...e, userId: profile.userId, byId: actorId, at });
    await this.audit.record({ at, actorId, entity: 'lifecycle', entityId: profile.userId, action: e.type, before, after: e.type === 'DEPARTMENT_TRANSFERRED'
      ? { date: e.date, departmentId: profile.departmentId, reportingManagerId: profile.reportingManagerId }
      : { date: e.date }, note: e.note });
  }

  async person(userId: string): Promise<PersonLifecycleDto> {
    const person = (await this.staff.all()).find((s) => s.id === userId);
    if (!person) throw AppError.notFound('No such staff member.');
    const profile = await this.profiles.find(userId);
    // Newest first; events of the same instant keep the order they were recorded in, reversed.
    const changes = await this.staff.designationHistory?.(userId) ?? [];
    const titles: LifecycleEvent[] = changes.map(({ before, after, at, byId }) => ({
      userId, type: 'DESIGNATION_CHANGED', date: this.clock.dateOf(at), at, byId,
      note: before + ' → ' + after,
    }));
    const edits = await this.staff.detailsHistory?.(userId) ?? [];
    const transitions: LifecycleEvent[] = edits.map(({ open, at, byId }) => ({
      userId, type: open ? 'DETAILS_REOPENED' : 'DETAILS_CLOSED',
      date: this.clock.dateOf(at), at, byId, note: null,
    }));
    const events = [...await this.events.forUser(userId), ...titles, ...transitions]
      .map((e, i) => ({ e, i }))
      .sort((a, b) => b.e.at.getTime() - a.e.at.getTime() || b.i - a.i)
      .map((x) => x.e);
    const names = await this.people.names([...new Set(events.map((e) => e.byId).filter((x): x is string => !!x))]);
    return {
      userId,
      name: person.name,
      status: profile?.status ?? 'ACTIVE',
      joiningDate: profile?.joiningDate ?? null,
      probationEndsOn: profile?.probationEndsOn ?? null,
      confirmedOn: profile?.confirmedOn ?? null,
      contractEndsOn: profile?.contractEndsOn ?? null,
      resignedOn: profile?.resignedOn ?? null,
      lastWorkingDay: profile?.lastWorkingDay ?? null,
      exitReason: profile?.exitReason ?? null,
      loginDisabledAt: loginCutoff(profile)?.toISOString() ?? null,
      noticeWaived: profile?.noticeWaived ?? false,
      noticeDays: profile ? await this.noticeDays(person, profile, this.today()) : 0,
      settlementRunId: await this.settlements.settlementOf(userId),
      events: events.map((e) => ({ type: e.type, date: e.date, note: e.note, byName: e.byId ? (names.get(e.byId) ?? null) : null, at: e.at.toISOString() })),
    };
  }

  async transfer(actorId: string, userId: string, body: TransferDepartmentBodyDto): Promise<PersonLifecycleDto> {
    const { person, profile } = await this.load(userId);
    if (!person.active || profile.status === 'EXITED') throw AppError.badRequest('This employee is no longer active.');
    if (profile.departmentId !== body.fromDepartmentId) throw AppError.conflict('The department changed. Refresh the profile.');
    if (profile.departmentId === body.departmentId) throw AppError.badRequest('Choose a different department.');
    if (body.date > this.today() || (profile.joiningDate && body.date < profile.joiningDate))
      throw AppError.badRequest('Use a date from the joining date through today.');
    const history = await this.events.forUser(userId);
    if (history.some((e) => e.type === 'DEPARTMENT_TRANSFERRED' && e.date > body.date))
      throw AppError.badRequest('The date cannot precede the last transfer.');
    const departments = await this.departments.list();
    const target = departments.find((d) => d.id === body.departmentId && d.active);
    if (!target) throw AppError.badRequest('Choose an active department.');
    const previous = departments.find((d) => d.id === profile.departmentId)?.name
      ?? (profile.departmentId ? 'Former department' : 'Unassigned');
    const managerId = body.reportingManagerId === undefined ? profile.reportingManagerId : body.reportingManagerId;
    let managerNote = '';
    if (body.reportingManagerId) {
      const manager = (await this.staff.all()).find((m) => m.id === managerId && m.active);
      if (!manager || manager.id === userId) throw AppError.badRequest('Choose another active employee as manager.');
      managerNote = ' · Manager: ' + manager.name;
    } else if (body.reportingManagerId === null) {
      managerNote = ' · No manager';
    }
    await this.record(actorId, { ...profile, departmentId: target.id, reportingManagerId: managerId }, {
      type: 'DEPARTMENT_TRANSFERRED', date: body.date,
      note: previous + ' → ' + target.name + managerNote + ' · ' + body.reason,
    }, { departmentId: profile.departmentId, reportingManagerId: profile.reportingManagerId });
    this.changes?.emit('employee.departmentChanged', {
      userId, before: profile.departmentId, after: target.id,
    });
    return this.person(userId);
  }

  async confirm(actorId: string, userId: string, date: string, note: string | null): Promise<PersonLifecycleDto> {
    const { profile } = await this.load(userId);
    if (profile.confirmedOn) throw AppError.conflict(`Already confirmed on ${profile.confirmedOn}.`);
    if (profile.joiningDate && date < profile.joiningDate) throw AppError.badRequest('Confirmation cannot be before the joining date.');
    await this.record(actorId, { ...profile, confirmedOn: date }, { type: 'PROBATION_CONFIRMED', date, note }, { confirmedOn: null });
    return this.person(userId);
  }

  async extend(actorId: string, userId: string, until: string, reason: string): Promise<PersonLifecycleDto> {
    const { profile } = await this.load(userId);
    if (profile.confirmedOn) throw AppError.conflict('Already confirmed; there is no probation to extend.');
    if (profile.probationEndsOn && until <= profile.probationEndsOn) throw AppError.badRequest(`The new end must be after ${profile.probationEndsOn}.`);
    await this.record(actorId, { ...profile, probationEndsOn: until }, { type: 'PROBATION_EXTENDED', date: until, note: reason }, { probationEndsOn: profile.probationEndsOn });
    return this.person(userId);
  }

  async startExit(actorId: string, userId: string, body: { resignedOn: string; lastWorkingDay: string; reason: string; noticeWaived: boolean; disableImmediately?: boolean }): Promise<PersonLifecycleDto> {
    const { profile } = await this.load(userId);
    if (profile.status === 'EXITED') throw AppError.conflict('They have already left.');
    if (profile.joiningDate && body.lastWorkingDay < profile.joiningDate) throw AppError.badRequest('The last working day is before the joining date.');
    if (await this.settlements.settlementOf(userId)) throw AppError.conflict('A final settlement is already started; change it there.');
    if (profile.status === 'NOTICE') throw AppError.conflict('Withdraw the existing resignation first.');
    const loginDisabledAt = body.disableImmediately
      ? this.clock.now()
      : scheduledCutoff(body.lastWorkingDay);
    const next: EmployeeProfile = { ...profile, loginDisabledAt, status: 'NOTICE', resignedOn: body.resignedOn, lastWorkingDay: body.lastWorkingDay, exitReason: body.reason, noticeWaived: body.noticeWaived };
    await this.record(actorId, next, { type: 'EXIT_STARTED', date: body.lastWorkingDay, note: body.reason + ' · Login cutoff: ' + loginDisabledAt.toISOString() }, { status: profile.status, lastWorkingDay: profile.lastWorkingDay });
    return this.person(userId);
  }

  async cancelExit(actorId: string, userId: string, reason: string): Promise<PersonLifecycleDto> {
    const { profile } = await this.load(userId);
    if (profile.status !== 'NOTICE') throw AppError.conflict('They are not serving notice.');
    if (await this.settlements.settlementOf(userId)) throw AppError.conflict('A final settlement is already started. Remove it first, or finish it.');
    const cutoff = loginCutoff(profile);
    const restoredAt = this.clock.now();
    // A backdated cutoff can precede the actual suspension by days.
    const previous = profile.sessionsInvalidBefore ?? null;
    const sessionsInvalidBefore = cutoff && cutoff <= restoredAt && (!previous || previous < restoredAt)
      ? restoredAt : previous;
    const next: EmployeeProfile = { ...profile, loginDisabledAt: null, sessionsInvalidBefore, status: 'ACTIVE', resignedOn: null, lastWorkingDay: null, exitReason: null, noticeWaived: false };
    await this.record(actorId, next, { type: 'EXIT_CANCELLED', date: this.today(), note: reason }, { status: 'NOTICE', lastWorkingDay: profile.lastWorkingDay });
    return this.person(userId);
  }

  /** What needs HR's attention: probations ending, contracts ending, people leaving. */
  async alerts(): Promise<LifecycleAlertDto[]> {
    const today = this.today();
    const settled = await this.settlements.settledEmployees();
    const staff = new Map((await this.staff.all()).map((s) => [s.id, s]));
    const out: LifecycleAlertDto[] = [];
    for (const p of await this.profiles.all()) {
      const person = staff.get(p.userId);
      if (!person || (!person.active && p.status === 'ACTIVE')) continue;
      const push = (kind: LifecycleAlertDto['kind'], date: string) => out.push({ userId: p.userId, name: person.name, kind, date, daysLeft: daysBetween(today, date) });
      if (p.probationEndsOn && !p.confirmedOn && p.status === 'ACTIVE') {
        if (p.probationEndsOn < today) push('PROBATION_OVERDUE', p.probationEndsOn);
        else if (p.probationEndsOn <= addDays(today, 15)) push('PROBATION_ENDING', p.probationEndsOn);
      }
      if (p.contractEndsOn && p.status === 'ACTIVE' && p.contractEndsOn <= addDays(today, 30)) push('CONTRACT_ENDING', p.contractEndsOn);
      if (p.status !== 'ACTIVE' && p.lastWorkingDay && p.resignedOn && !settled.has(p.userId)) push(p.lastWorkingDay < today ? 'SETTLEMENT_DUE' : 'LEAVING', p.lastWorkingDay);
    }
    return out.sort((a, b) => a.daysLeft - b.daysLeft);
  }
}

/** Scheduler and finalization share one conditional transition. */
export class SettlementCompletion implements Pick<SettlementHooks, 'completed'> {
  constructor(
    private readonly profiles: {
      dueNotices(today: string): Promise<Array<{ userId: string; lastWorkingDay: string }>>;
      markExited(userId: string, day: string, at: Date, actorId: string | null): Promise<boolean>;
    },
    private readonly events: LifecycleEventRepositoryPort,
    private readonly access: StaffAccessPort,
    private readonly leavePayout: (userId: string, runId: string, revision: number, date: string, actorId: string, encashed: Array<{ typeCode: string; days: number }>) => Promise<void>,
    private readonly clock: BusinessClock,
  ) {}

  private async exit(userId: string, day: string, at: Date, actorId: string | null) {
    if (!(await this.profiles.markExited(userId, day, at, actorId))) return;
    await this.events.add({ userId, type: 'EXITED', date: day, note: 'Last working day completed', byId: actorId, at });
    await this.access.setActive(userId, false);
  }

  async processDue() {
    const at = this.clock.now();
    const today = new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
    const due = await this.profiles.dueNotices(today);
    for (const p of due) {
      if (p.lastWorkingDay < today) await this.exit(p.userId, p.lastWorkingDay, at, null);
    }
    return due.length;
  }

  async completed(input: Parameters<SettlementHooks['completed']>[0]): Promise<void> {
    if (input.encashed.length) await this.leavePayout(input.userId, input.runId, input.revision, input.lastWorkingDay, input.actorId, input.encashed);
    await this.exit(input.userId, input.lastWorkingDay, this.clock.now(), input.actorId);
  }
}
