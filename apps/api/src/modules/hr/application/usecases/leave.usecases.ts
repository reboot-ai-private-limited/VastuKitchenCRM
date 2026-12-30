import type {
  AdjustLeaveBodyDto,
  LeaveBalancesSheetDto,
  LeaveQuoteDto,
  LeaveRequestDto,
  LeaveTypeDto,
  PersonLeaveDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { balanceOf, dueAccruals, dueYearEnds, effectiveRules, explainPolicy, leaveDays, leaveYearOf, resolvePolicy, type EntitlementPayload, type PolicySubject } from '../../engine/index.js';
import type {
  EmployeeProfile,
  EmployeeProfileRepositoryPort,
  HrAuditPort,
  HrSettingsPort,
  LeaveDaysPort,
  LeaveLedgerRepositoryPort,
  LeaveRequest,
  LeaveRequestRepositoryPort,
  LeaveType,
  LeaveTypeRepositoryPort,
  PayrollLockPort,
  PeopleNamesPort,
  StaffDirectoryPort,
  StaffRecord,
  StoredLeaveEntry,
} from '../../domain/ports.js';
import { loadCalendars } from '../services/attendanceCalendar.js';
import type { BusinessClock } from '../services/clock.js';
import type { HrPolicyReader } from './hrSettings.usecases.js';

/**
 * Leave (ADR-0013, Phase 3). Balances are ledger sums; credits and year ends are written when a
 * balance is read, once per period, so there is no scheduled job to miss.
 */

export interface LeaveViewer {
  id: string;
  role: string;
  isLead?: boolean | undefined;
  /** Sees everyone's leave. */
  canViewAll: boolean;
  /** Decides and adjusts for everyone. */
  canEditAll: boolean;
}

/** The usual Indian set, for "Add the usual leave types". */
export const LEAVE_TYPE_PRESETS: Array<Omit<LeaveType, 'id'>> = [
  { code: 'CL', name: 'Casual leave', paid: true, accrual: 'YEARLY', accrualDays: 12, carryForwardMax: 0, encashOnExit: false, halfDayAllowed: true, usableOnProbation: true, employmentTypes: [], active: true },
  { code: 'SL', name: 'Sick leave', paid: true, accrual: 'YEARLY', accrualDays: 6, carryForwardMax: 0, encashOnExit: false, halfDayAllowed: true, usableOnProbation: true, employmentTypes: [], active: true },
  { code: 'EL', name: 'Earned leave', paid: true, accrual: 'MONTHLY', accrualDays: 1.25, carryForwardMax: 30, encashOnExit: true, halfDayAllowed: false, usableOnProbation: false, employmentTypes: ['SALARIED'], active: true },
  { code: 'LWP', name: 'Leave without pay', paid: false, accrual: 'NONE', accrualDays: 0, carryForwardMax: null, encashOnExit: false, halfDayAllowed: true, usableOnProbation: true, employmentTypes: [], active: true },
];

const tracked = (t: LeaveType) => t.accrual !== 'NONE';
const subjectOf = (p: StaffRecord): PolicySubject => ({ employeeId: p.id, role: p.role, employmentType: p.employmentType });
const NO_RULES: EntitlementPayload = { overrides: [] };
/**
 * The balance now: every entry counts, including leave already approved for a later date (it is
 * spoken for). Credits are only ever written up to today, so nothing is counted early.
 */
const currentBalance = (entries: readonly StoredLeaveEntry[], code: string) => balanceOf(entries, code, '9999-12-31');
const applies = (t: LeaveType, p: StaffRecord) => t.employmentTypes.length === 0 || t.employmentTypes.includes(p.employmentType);

export class LeaveUseCases implements LeaveDaysPort {
  constructor(
    private readonly types: LeaveTypeRepositoryPort,
    private readonly ledger: LeaveLedgerRepositoryPort,
    private readonly requests: LeaveRequestRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly profiles: EmployeeProfileRepositoryPort,
    private readonly settings: HrSettingsPort,
    private readonly policies: HrPolicyReader,
    private readonly people: PeopleNamesPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
    private readonly lock: PayrollLockPort | null = null,
  ) {}

  /** Leave touching a month whose payroll is finalized cannot be added, approved or cancelled. */
  private async lockedMonth(from: string, to: string, userId?: string): Promise<string | null> {
    if (!this.lock) return null;
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = m.endsWith('-12') ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 5)}${String(Number(m.slice(5)) + 1).padStart(2, '0')}`)
      if (await this.lock.isLocked(m, userId)) return m;
    return null;
  }

  private today() {
    return this.clock.dateOf(this.clock.now());
  }

  private async yearStart(): Promise<number> {
    return ((await this.policies.on('leaveYear', this.today())) as { startMonth: number }).startMonth;
  }

  private async person(userId: string): Promise<StaffRecord> {
    const p = (await this.staff.all()).find((s) => s.id === userId);
    if (!p) throw AppError.notFound('No such staff member.');
    return p;
  }

  // ---- types ----

  async listTypes(): Promise<LeaveTypeDto[]> {
    return (await this.types.all()).sort((a, b) => Number(b.active) - Number(a.active) || a.code.localeCompare(b.code)) as LeaveTypeDto[];
  }

  async saveType(actorId: string, id: string | null, body: Omit<LeaveType, 'id'>): Promise<LeaveTypeDto> {
    const all = await this.types.all();
    const before = id ? all.find((t) => t.id === id) : null;
    if (id && !before) throw AppError.notFound('No such leave type.');
    if (before && before.code !== body.code) throw AppError.badRequest('The code of a leave type cannot change; it is on every balance.');
    if (all.some((t) => t.code === body.code && t.id !== id)) throw AppError.conflict(`There is already a leave type ${body.code}.`);
    const saved = id ? await this.types.update(id, body) : await this.types.create(body);
    if (!saved) throw AppError.notFound('No such leave type.');
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'leaveType', entityId: saved.id, action: id ? 'UPDATE' : 'CREATE', before: before ?? null, after: body, note: null });
    return saved as LeaveTypeDto;
  }

  /** Adds the usual types that are not there yet (by code). */
  async addPresets(actorId: string): Promise<LeaveTypeDto[]> {
    const have = new Set((await this.types.all()).map((t) => t.code));
    for (const p of LEAVE_TYPE_PRESETS) if (!have.has(p.code)) await this.saveType(actorId, null, p);
    return this.listTypes();
  }

  /** The numbers in force for one person and leave type on a date, and which rule they come from. */
  private async rulesFor(person: StaffRecord, profile: EmployeeProfile | null, type: LeaveType, date: string) {
    const exp = explainPolicy(await this.policies.versionsOf('leaveEntitlement'), NO_RULES, date, subjectOf(person));
    const o = (exp.payload as EntitlementPayload).overrides.find((x) => x.typeCode === type.code);
    const level = o && exp.version ? exp.version.scope.level : null;
    const fromName = !level ? null : level === 'EMPLOYEE' ? person.name : level === 'ORG' ? null : (exp.version!.scope.ref ?? null);
    return { ...effectiveRules(type, o, profile?.joiningDate ?? null, date), from: (level ?? 'TYPE') as 'TYPE' | NonNullable<typeof level>, fromName };
  }

  // ---- balances ----

  /** Writes the credits and year ends now due, then returns every entry of the person. */
  private async sync(person: StaffRecord, profile: EmployeeProfile | null, types: LeaveType[], yearStart: number): Promise<StoredLeaveEntry[]> {
    const entries = await this.ledger.forUser(person.id);
    const joining = profile?.joiningDate;
    if (!joining) return entries;
    const nowDay = this.today();
    const today = profile.lastWorkingDay && profile.lastWorkingDay < nowDay ? profile.lastWorkingDay : nowDay;
    const now = this.clock.now();
    const add: StoredLeaveEntry[] = [];
    const versions = await this.policies.versionsOf('leaveEntitlement');
    const who = subjectOf(person);
    for (const t of types.filter((x) => x.active && tracked(x) && applies(x, person))) {
      const rulesOn = (date: string) => {
        const o = (resolvePolicy(versions, NO_RULES, date, who).payload as EntitlementPayload).overrides.find((x) => x.typeCode === t.code);
        return effectiveRules(t, o, joining, date);
      };
      // Not for them (from today): nothing new is earned; what they already hold stays.
      if (!rulesOn(today).eligible) continue;
      const keys = new Set(entries.filter((e) => e.typeCode === t.code && e.key).map((e) => e.key!));
      const credits = dueAccruals(t, joining, today, yearStart, keys, rulesOn).map((e) => ({ ...e, userId: person.id, byId: null, at: now }));
      const withCredits = [...entries, ...credits];
      const yearEnds = dueYearEnds(t, withCredits, today, yearStart, keys, rulesOn).map((e) => ({ ...e, userId: person.id, byId: null, at: now }));
      add.push(...credits, ...yearEnds);
    }
    if (add.length) await this.ledger.add(add);
    return [...entries, ...add];
  }

  async personLeave(viewer: LeaveViewer, userId: string): Promise<PersonLeaveDto> {
    if (!viewer.canViewAll && viewer.id !== userId) throw AppError.forbidden();
    const person = await this.person(userId);
    const [profile, types, yearStart] = await Promise.all([this.profiles.find(userId), this.types.all(), this.yearStart()]);
    const entries = await this.sync(person, profile, types, yearStart);
    const today = this.today();
    const year = leaveYearOf(today, yearStart);
    const pending = await this.requests.list({ userIds: [userId], statuses: ['PENDING'] });
    const names = await this.people.names([...new Set(entries.map((e) => e.byId).filter((x): x is string => !!x))]);

    const visible: Array<{ t: LeaveType; rule: Awaited<ReturnType<LeaveUseCases['rulesFor']>> }> = [];
    for (const t of types.filter((x) => x.active && applies(x, person)).sort((a, b) => a.code.localeCompare(b.code))) {
      const rule = await this.rulesFor(person, profile, t, today);
      // A type that is not for them is hidden, unless they still hold some of it.
      if (rule.eligible || currentBalance(entries, t.code) !== 0) visible.push({ t, rule });
    }
    const balances = visible
      .map(({ t, rule }) => {
        const balance = currentBalance(entries, t.code);
        const asked = pending.filter((r) => r.typeCode === t.code).reduce((s, r) => s + r.days, 0);
        const used = entries
          .filter((e) => e.typeCode === t.code && e.date >= year.start && e.date <= year.end && (e.kind === 'USE' || e.kind === 'CANCEL_USE'))
          .reduce((s, e) => s - e.days, 0);
        return {
          typeCode: t.code,
          name: t.name,
          paid: t.paid,
          tracked: tracked(t),
          balance: tracked(t) ? balance : 0,
          pending: asked,
          usedThisYear: used,
          available: tracked(t) ? balance - asked : null,
          rule: { accrualDays: rule.accrualDays, carryForwardMax: rule.carryForwardMax, from: rule.from, fromName: rule.fromName },
        };
      });
    return {
      userId,
      name: person.name,
      leaveYear: year,
      joiningDate: profile?.joiningDate ?? null,
      onProbationUntil: profile?.probationEndsOn && !profile.confirmedOn && profile.probationEndsOn >= today ? profile.probationEndsOn : null,
      balances,
      entries: [...entries]
        .filter((e) => e.days !== 0)
        .sort((a, b) => b.date.localeCompare(a.date) || b.at.getTime() - a.at.getTime())
        .map((e) => ({ typeCode: e.typeCode, date: e.date, kind: e.kind, days: e.days, note: e.note, byName: e.byId ? (names.get(e.byId) ?? null) : null })),
    };
  }

  async sheet(): Promise<LeaveBalancesSheetDto> {
    const [staff, types, yearStart] = await Promise.all([this.staff.all(), this.types.all(), this.yearStart()]);
    const active = types.filter((t) => t.active && tracked(t)).sort((a, b) => a.code.localeCompare(b.code));
    const rows = [];
    for (const p of staff.filter((s) => s.active && s.attendanceType !== null).sort((a, b) => a.name.localeCompare(b.name))) {
      const profile = await this.profiles.find(p.id);
      const entries = await this.sync(p, profile, types, yearStart);
      rows.push({
        userId: p.id,
        name: p.name,
        joiningDate: profile?.joiningDate ?? null,
        balances: Object.fromEntries(active.filter((t) => applies(t, p)).map((t) => [t.code, currentBalance(entries, t.code)])),
      });
    }
    return { types: active.map((t) => ({ code: t.code, name: t.name })), rows };
  }

  async adjust(actorId: string, body: AdjustLeaveBodyDto): Promise<PersonLeaveDto> {
    await this.person(body.userId);
    const type = (await this.types.all()).find((t) => t.code === body.typeCode);
    if (!type || !tracked(type)) throw AppError.badRequest('Pick a leave type that keeps a balance.');
    const at = this.clock.now();
    await this.ledger.add([{ userId: body.userId, typeCode: body.typeCode, date: body.date, kind: 'ADJUST', days: body.days, key: null, note: body.note, byId: actorId, at }]);
    await this.audit.record({ at, actorId, entity: 'leaveBalance', entityId: body.userId, action: 'ADJUST', before: null, after: { typeCode: body.typeCode, days: body.days, date: body.date }, note: body.note });
    return this.personLeave({ id: actorId, role: 'ADMIN', canViewAll: true, canEditAll: true }, body.userId);
  }

  // ---- requests ----

  /** What a request would cost and whether it can be asked for. `ignoreRequestId`: re-checking that request itself. */
  async quote(userId: string, body: { typeCode: string; from: string; to: string; halfDay: boolean }, ignoreRequestId?: string): Promise<LeaveQuoteDto & { type: LeaveType | null }> {
    const person = await this.person(userId);
    const type = (await this.types.all()).find((t) => t.code === body.typeCode && t.active) ?? null;
    const fail = (problem: string, days = 0, dates: string[] = []) => ({ days, dates, balance: null, availableAfter: null, problem, type });
    if (!type) return fail('No such leave type.');
    if (!applies(type, person)) return fail(`${type.name} is not for ${person.employmentType.toLowerCase()} staff.`);
    const profile = await this.profiles.find(userId);
    const rule = await this.rulesFor(person, profile, type, body.from);
    if (!rule.eligible) return fail(`${type.name} is not part of your leave.`);
    if (body.halfDay && !type.halfDayAllowed) return fail(`${type.name} cannot be taken as a half day.`);

    const locked = await this.lockedMonth(body.from, body.to, userId);
    if (locked) return fail(`The payroll for ${locked} is finalized; leave in that month cannot change.`);
    const calendar = (await loadCalendars(this.settings, this.today())).of(person);
    const { days, dates } = leaveDays(body.from, body.to, body.halfDay, calendar.isNonWorking);
    if (days === 0) return fail('Those days are all weekly offs or holidays.', 0, dates);
    if (dates.length > 62) return fail('Ask for at most two months at a time.', days, dates);

    if (!rule.usableOnProbation && profile?.probationEndsOn && !profile.confirmedOn && body.from <= profile.probationEndsOn)
      return fail(`${type.name} can be taken after probation (it ends ${profile.probationEndsOn}).`, days, dates);

    const clash = (await this.requests.list({ userIds: [userId], statuses: ['PENDING', 'APPROVED'], overlaps: { from: body.from, to: body.to } })).filter(
      (r) => r.id !== ignoreRequestId && r.dates.some((d) => dates.includes(d)),
    );
    if (clash.length) return fail(`You already have ${clash[0]!.typeCode} on ${clash[0]!.from}${clash[0]!.to !== clash[0]!.from ? ` – ${clash[0]!.to}` : ''}.`, days, dates);

    if (!tracked(type)) return { days, dates, balance: null, availableAfter: null, problem: null, type };
    const [types, yearStart] = await Promise.all([this.types.all(), this.yearStart()]);
    const entries = await this.sync(person, profile, types, yearStart);
    const balance = currentBalance(entries, type.code);
    const pending = (await this.requests.list({ userIds: [userId], statuses: ['PENDING'] }))
      .filter((r) => r.typeCode === type.code && r.id !== ignoreRequestId)
      .reduce((s, r) => s + r.days, 0);
    const availableAfter = balance - pending - days;
    const problem =
      availableAfter < 0
        ? `Not enough ${type.name}: ${balance - pending} day${balance - pending === 1 ? '' : 's'} available, ${days} asked.`
        : null;
    return { days, dates, balance, availableAfter, problem, type };
  }

  private canDecide(viewer: LeaveViewer, requester: StaffRecord | undefined): boolean {
    if (!requester || viewer.id === requester.id) return false;
    return viewer.canEditAll || (viewer.isLead === true && viewer.role === requester.role);
  }

  private async toDtos(rows: LeaveRequest[], viewer: LeaveViewer): Promise<LeaveRequestDto[]> {
    const [staff, types] = await Promise.all([this.staff.all(), this.types.all()]);
    const byId = new Map(staff.map((s) => [s.id, s]));
    const names = await this.people.names([...new Set(rows.map((r) => r.decidedById).filter((x): x is string => !!x))]);
    const today = this.today();
    return rows
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((r) => ({
        id: r.id,
        userId: r.userId,
        userName: byId.get(r.userId)?.name ?? 'Someone',
        typeCode: r.typeCode,
        typeName: types.find((t) => t.code === r.typeCode)?.name ?? r.typeCode,
        from: r.from,
        to: r.to,
        halfDay: r.halfDay,
        days: r.days,
        reason: r.reason,
        ...(r.unpaid ? { unpaid: true } : {}),
        ...(r.byHr ? { byHr: true } : {}),
        status: r.status,
        decidedByName: r.decidedById ? (names.get(r.decidedById) ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        createdAt: r.createdAt.toISOString(),
        canDecide: r.status === 'PENDING' && this.canDecide(viewer, byId.get(r.userId)),
        canCancel:
          (r.userId === viewer.id && (r.status === 'PENDING' || (r.status === 'APPROVED' && r.from > today))) ||
          (viewer.canEditAll && r.status === 'APPROVED'),
      }));
  }

  async request(viewer: LeaveViewer, body: { typeCode: string; from: string; to: string; halfDay: boolean; reason: string }): Promise<LeaveRequestDto> {
    const q = await this.quote(viewer.id, body);
    if (q.problem) throw AppError.badRequest(q.problem, [{ path: ['typeCode'], message: q.problem }]);
    const created = await this.requests.create({
      userId: viewer.id,
      typeCode: body.typeCode,
      from: body.from,
      to: body.to,
      halfDay: body.halfDay,
      dates: q.dates,
      days: q.days,
      reason: body.reason,
      status: 'PENDING',
      decidedById: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: this.clock.now(),
    });
    return (await this.toDtos([created], viewer))[0]!;
  }

  /**
   * HR adds leave for someone (a day they were away and nobody asked, or a sick day phoned in):
   * approved at once, same checks as a request, paid by the type or marked unpaid.
   */
  async grant(viewer: LeaveViewer, body: { userId: string; typeCode: string; from: string; to: string; halfDay: boolean; unpaid: boolean; reason: string }): Promise<LeaveRequestDto> {
    if (!viewer.canEditAll) throw AppError.forbidden();
    const q = await this.quote(body.userId, body);
    // Unpaid days take nothing from the balance, so a short balance is no problem for them.
    const problem = body.unpaid && q.problem?.startsWith('Not enough') ? null : q.problem;
    if (problem) throw AppError.badRequest(problem, [{ path: ['typeCode'], message: problem }]);
    const at = this.clock.now();
    const created = await this.requests.create({
      userId: body.userId,
      typeCode: body.typeCode,
      from: body.from,
      to: body.to,
      halfDay: body.halfDay,
      dates: q.dates,
      days: q.days,
      reason: body.reason,
      ...(body.unpaid ? { unpaid: true } : {}),
      byHr: true,
      status: 'APPROVED',
      decidedById: viewer.id,
      decidedAt: at,
      decisionNote: 'Added by HR',
      createdAt: at,
    });
    if (q.type && tracked(q.type) && !body.unpaid)
      await this.ledger.add([{ userId: body.userId, typeCode: body.typeCode, date: body.from, kind: 'USE', days: -q.days, key: `REQ:${created.id}`, note: `${body.from}${body.to !== body.from ? ` – ${body.to}` : ''}${body.halfDay ? ' (half day)' : ''}`, byId: viewer.id, at }]);
    await this.audit.record({ at, actorId: viewer.id, entity: 'leaveRequest', entityId: created.id, action: 'GRANTED', before: null, after: { userId: body.userId, typeCode: body.typeCode, from: body.from, to: body.to, days: q.days, unpaid: body.unpaid }, note: body.reason });
    return (await this.toDtos([created], viewer))[0]!;
  }

  async list(viewer: LeaveViewer, view: 'mine' | 'inbox' | 'all', status?: LeaveRequest['status']): Promise<LeaveRequestDto[]> {
    const statuses = status ? [status] : undefined;
    if (view === 'mine') return this.toDtos(await this.requests.list({ userIds: [viewer.id], statuses }), viewer);
    if (view === 'all') {
      if (!viewer.canViewAll) throw AppError.forbidden();
      return this.toDtos(await this.requests.list({ statuses }), viewer);
    }
    const mine = (await this.staff.all()).filter((s) => this.canDecide(viewer, s)).map((s) => s.id);
    return mine.length ? this.toDtos(await this.requests.list({ userIds: mine, statuses }), viewer) : [];
  }

  async decide(viewer: LeaveViewer, id: string, decision: 'APPROVE' | 'REJECT', note: string | null): Promise<LeaveRequestDto> {
    const r = await this.requests.find(id);
    if (!r) throw AppError.notFound('No such leave request.');
    const requester = (await this.staff.all()).find((s) => s.id === r.userId);
    if (!this.canDecide(viewer, requester)) throw AppError.forbidden('You cannot decide this request.');
    if (r.status !== 'PENDING') throw AppError.conflict('This request was already decided.');
    const at = this.clock.now();
    if (decision === 'APPROVE') {
      // Balances may have moved since it was asked; the same checks apply now.
      const q = await this.quote(r.userId, r, r.id);
      if (q.problem) throw AppError.conflict(q.problem);
      const done = await this.requests.setStatus(id, ['PENDING'], 'APPROVED', viewer.id, at, note);
      if (!done) throw AppError.conflict('This request was already decided.');
      if (q.type && tracked(q.type))
        await this.ledger.add([{ userId: r.userId, typeCode: r.typeCode, date: r.from, kind: 'USE', days: -r.days, key: `REQ:${r.id}`, note: `${r.from}${r.to !== r.from ? ` – ${r.to}` : ''}${r.halfDay ? ' (half day)' : ''}`, byId: viewer.id, at }]);
      await this.audit.record({ at, actorId: viewer.id, entity: 'leaveRequest', entityId: id, action: 'APPROVED', before: null, after: { typeCode: r.typeCode, from: r.from, to: r.to, days: r.days }, note });
      return (await this.toDtos([done], viewer))[0]!;
    }
    const done = await this.requests.setStatus(id, ['PENDING'], 'REJECTED', viewer.id, at, note);
    if (!done) throw AppError.conflict('This request was already decided.');
    await this.audit.record({ at, actorId: viewer.id, entity: 'leaveRequest', entityId: id, action: 'REJECTED', before: null, after: null, note });
    return (await this.toDtos([done], viewer))[0]!;
  }

  /** The person: pending, or approved and not started. HR: any approved one (the days go back). */
  async cancel(viewer: LeaveViewer, id: string): Promise<LeaveRequestDto> {
    const r = await this.requests.find(id);
    if (!r || (r.userId !== viewer.id && !viewer.canEditAll)) throw AppError.notFound('No such leave request.');
    const [dto] = await this.toDtos([r], viewer);
    if (!dto!.canCancel) throw AppError.conflict(r.status === 'APPROVED' ? 'Leave that has started can only be cancelled by HR.' : 'This request is already closed.');
    if (r.status === 'APPROVED') {
      const locked = await this.lockedMonth(r.from, r.to, r.userId);
      if (locked) throw AppError.conflict(`The payroll for ${locked} is finalized; this leave can no longer be cancelled.`);
    }
    const at = this.clock.now();
    const done = await this.requests.setStatus(id, ['PENDING', 'APPROVED'], 'CANCELLED', viewer.id, at, null);
    if (!done) throw AppError.conflict('This request is already closed.');
    if (r.status === 'APPROVED') {
      const type = (await this.types.all()).find((t) => t.code === r.typeCode);
      if (type && tracked(type) && !r.unpaid)
        await this.ledger.add([{ userId: r.userId, typeCode: r.typeCode, date: r.from, kind: 'CANCEL_USE', days: r.days, key: `CANCEL:${r.id}`, note: `Cancelled ${r.from}${r.to !== r.from ? ` – ${r.to}` : ''}`, byId: viewer.id, at }]);
      await this.audit.record({ at, actorId: viewer.id, entity: 'leaveRequest', entityId: id, action: 'CANCELLED', before: { status: 'APPROVED' }, after: null, note: null });
    }
    return (await this.toDtos([done], viewer))[0]!;
  }

  // ---- leaving ----

  /** Balances of types paid out on exit, as of now (credits up to today written first). */
  async exitBalances(userId: string): Promise<Array<{ typeCode: string; name: string; days: number }>> {
    const person = await this.person(userId);
    const [profile, types, yearStart] = await Promise.all([this.profiles.find(userId), this.types.all(), this.yearStart()]);
    const entries = await this.sync(person, profile, types, yearStart);
    return types
      .filter((t) => t.active && tracked(t) && t.encashOnExit && applies(t, person))
      .map((t) => ({ typeCode: t.code, name: t.name, days: profile?.lastWorkingDay ? balanceOf(entries, t.code, profile.lastWorkingDay) : currentBalance(entries, t.code) }))
      .filter((b) => b.days > 0);
  }

  private payoutKey(runId: string, revision: number) {
    // Keep the original key for settlements finalized before revisions were supported.
    return 'EXIT:' + runId + (revision === 1 ? '' : ':' + revision);
  }

  /** Restore only deductions actually posted for this revision, keeping the original ledger intact. */
  async reverseExitPayout(userId: string, runId: string, revision: number, actorId: string) {
    const key = this.payoutKey(runId, revision);
    const debits = (await this.ledger.forUser(userId)).filter((e) => e.key === key && e.kind === 'ENCASH' && e.days < 0);
    const at = this.clock.now();
    await this.ledger.add(debits.map((e) => ({
      userId, typeCode: e.typeCode, date: e.date, kind: 'ADJUST' as const, days: -e.days,
      key: 'REOPEN:' + key, note: 'Final settlement reopened', byId: actorId, at,
    })));
  }

  /** One payout per settlement revision. */
  async recordExitPayout(userId: string, runId: string, revision: number, date: string, actorId: string, encashed: Array<{ typeCode: string; days: number }>): Promise<void> {
    const at = this.clock.now();
    await this.ledger.add(
      encashed.map((e) => ({ userId, typeCode: e.typeCode, date, kind: 'ENCASH' as const, days: -e.days, key: this.payoutKey(runId, revision), note: 'Paid out in the final settlement', byId: actorId, at })),
    );
  }

  // ---- for the day ledger ----

  async forMonth(month: string) {
    const [types, approved] = await Promise.all([this.types.all(), this.requests.list({ statuses: ['APPROVED'], overlaps: { from: `${month}-01`, to: `${month}-31` } })]);
    const out = new Map<string, Map<string, { type: string; fraction: 1 | 0.5; paid: boolean }>>();
    for (const r of approved) {
      const paid = r.unpaid ? false : (types.find((t) => t.code === r.typeCode)?.paid ?? true);
      const mine = out.get(r.userId) ?? new Map();
      for (const d of r.dates) if (d.startsWith(month)) mine.set(d, { type: r.typeCode, fraction: r.halfDay ? 0.5 : 1, paid });
      out.set(r.userId, mine);
    }
    return out;
  }
}
