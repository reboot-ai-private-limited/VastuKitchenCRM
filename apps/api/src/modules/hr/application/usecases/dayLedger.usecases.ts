import type {
  AttendancePolicyDto,
  DayAdjustBodyDto,
  DayAdjustmentDto,
  OvertimeMonthDto, OvertimeSheetDto,
  DayLedgerDto,
  HolidayDto,
  HolidaysBulkResultDto,
  LedgerMonthDto,
  RegularizationDto,
  RequestRegularizationBodyDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { datesOfMonth } from '@/shared/time/weeklyOff.js';
import { applyDayOverrides, buildLedger, countingFor, overtimeEligibility, countWords, dayOvertime, hoursText, ratePerHourFor, summarize, summarizeOvertime, totalMinutes, type DayInput, type LedgerDay, type OvertimePolicy, type PayDay, type PersonOvertime } from '../../engine/index.js';
import type {
  AttendanceRepositoryPort,
  DayAdjustment,
  DayAdjustmentRepositoryPort,
  EmployeeProfileRepositoryPort,
  HolidayRepositoryPort,
  HrAuditPort,
  HrSettingsPort,
  LeaveDaysPort,
  PayrollLockPort,
  PeopleNamesPort,
  Regularization,
  RegularizationRepositoryPort,
  StaffDirectoryPort,
  StaffRecord,
} from '../../domain/ports.js';
import type { AttendanceRecord } from '../../domain/hr.entity.js';
import { loadCalendars, type Calendars } from '../services/attendanceCalendar.js';
import type { BusinessClock } from '../services/clock.js';
import type { SetDayUseCase, Viewer } from './attendance.usecases.js';
import type { HrPolicyReader } from './hrSettings.usecases.js';

/**
 * Phase 2 (ADR-0013): holidays, people asking to correct a day, and the day ledger — one status
 * per person per day, which payroll reads.
 */

// ---- holidays ----

export class HolidayUseCases {
  constructor(
    private readonly holidays: HolidayRepositoryPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
    private readonly lock: PayrollLockPort | null = null,
  ) {}

  private async assertOpen(date: string) {
    if (await this.lock?.isLocked(date.slice(0, 7)))
      throw AppError.conflict('The payroll for that month is finalized, so its holidays cannot change.');
  }

  async list(year: number): Promise<HolidayDto[]> {
    return (await this.holidays.all())
      .filter((h) => h.date.startsWith(`${year}-`))
      .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  }

  async save(actorId: string | null, id: string | null, body: { date: string; name: string; states: string[] }): Promise<HolidayDto> {
    await this.assertOpen(body.date);
    const before = id ? (await this.holidays.all()).find((h) => h.id === id) : undefined;
    if (before) await this.assertOpen(before.date);
    const clash = (await this.holidays.all()).find((h) => h.date === body.date && h.name.toLowerCase() === body.name.toLowerCase() && h.id !== id);
    if (clash) throw AppError.conflict(`${body.name} is already on ${body.date}.`);
    const data = { ...body, states: [...new Set(body.states)].sort() };
    const saved = id ? await this.holidays.update(id, data) : await this.holidays.create(data);
    if (!saved) throw AppError.notFound('No such holiday.');
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'holiday', entityId: saved.id, action: id ? 'UPDATE' : 'CREATE', before: null, after: data, note: null });
    return saved;
  }

  /**
   * Several new holidays, each judged like `save` (finalized-month lock, same name on the same day,
   * audit) and reported on its own: one bad row never stops the others.
   */
  async saveMany(actorId: string | null, rows: Array<{ date: string; name: string; states: string[] }>): Promise<HolidaysBulkResultDto> {
    const results: HolidaysBulkResultDto['results'] = [];
    for (const [i, body] of rows.entries()) {
      const row = i + 1;
      try {
        if (await this.lock?.isLocked(body.date.slice(0, 7))) {
          results.push({ row, status: 'locked', message: 'The payroll for that month is finalized, so its holidays cannot change.', holiday: null });
          continue;
        }
        const taken = (await this.holidays.all()).some((h) => h.date === body.date && h.name.toLowerCase() === body.name.toLowerCase());
        if (taken) {
          results.push({ row, status: 'duplicate', message: `${body.name} is already on ${body.date}.`, holiday: null });
          continue;
        }
        results.push({ row, status: 'created', message: null, holiday: await this.save(actorId, null, body) });
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        // A clash that slipped in between the check and the write is still just a duplicate.
        results.push({ row, status: e.statusCode === 409 ? 'duplicate' : 'failed', message: e.message, holiday: null });
      }
    }
    const count = (s: HolidaysBulkResultDto['results'][number]['status']) => results.filter((r) => r.status === s).length;
    return { created: count('created'), duplicates: count('duplicate'), locked: count('locked'), failed: count('failed'), results };
  }

  async remove(actorId: string, id: string): Promise<void> {
    const existing = (await this.holidays.all()).find((h) => h.id === id);
    if (existing) await this.assertOpen(existing.date);
    const gone = await this.holidays.remove(id);
    if (!gone) throw AppError.notFound('No such holiday.');
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'holiday', entityId: id, action: 'DELETE', before: gone, after: null, note: null });
  }
}

// ---- the day ledger ----

const lastDayOf = (month: string): string => `${month}-${String(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}`;
const nextMonthOf = (m: string): string => {
  const y = +m.slice(0, 4);
  const mo = +m.slice(5, 7);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};

export class DayLedgerUseCases {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly settings: HrSettingsPort,
    private readonly policies: HrPolicyReader,
    private readonly clock: BusinessClock,
    /** Approved leave by person and date; without it nobody is on leave. */
    private readonly leave: LeaveDaysPort | null = null,
    /** Their own overtime setting (company rate, a custom rate or none); without it everyone follows the company. */
    private readonly profiles: Pick<EmployeeProfileRepositoryPort, 'find'> | null = null,
    /** HR's edits of people's days; without it the days are the records' alone. */
    private readonly adjustments: DayAdjustmentRepositoryPort | null = null,
  ) {}

  private today(): string {
    return this.clock.dateOf(this.clock.now());
  }

  /** Minutes since local midnight on `date`. */
  private minutesOf(date: string, instant: Date): number {
    return Math.round((instant.getTime() - this.clock.at(date, '00:00').getTime()) / 60_000);
  }

  private async ledgerOf(
    person: StaffRecord,
    month: string,
    records: AttendanceRecord[],
    calendars: Calendars,
    leave: Map<string, { type: string; fraction: 1 | 0.5; paid: boolean }> | undefined,
    adjusted: readonly DayAdjustment[] = [],
    /** The overtime rule and the person's own setting, when the caller has them already. */
    known?: { rule: OvertimePolicy; own: PersonOvertime | null },
  ): Promise<PayDay[]> {
    const today = this.today();
    const calendar = calendars.of(person);
    const byDate = new Map(records.map((r) => [r.date, r]));
    // The rules in force on the month's first day; a mid-month change applies from the next month.
    const rules = (await this.policies.on('attendance', `${month}-01`, {
      employeeId: person.id,
      role: person.role,
      employmentType: person.employmentType,
    })) as AttendancePolicyDto;
    const inputs: DayInput[] = datesOfMonth(month).map((date) => {
      const r = byDate.get(date);
      return {
        date,
        weeklyOff: calendar.isOff(date),
        holiday: calendar.holiday(date),
        punch: r ? { inMin: this.minutesOf(date, r.inAt), outMin: r.outAt ? this.minutesOf(date, r.outAt) : null } : null,
        leave: leave?.get(date) ?? null,
      };
    });
    const days = buildLedger(inputs, rules, today);
    // HR's edits of days go over the records: status, times and overtime, so every screen and payroll agree.
    const own = known ? known.own : ((await this.profiles?.find(person.id))?.overtime ?? null);
    const rule = known ? known.rule : ((await this.policies.on('overtime', lastDayOf(month), { employeeId: person.id, role: person.role, employmentType: person.employmentType })) as OvertimePolicy);
    return applyDayOverrides(days, adjusted.map(({ date, status, inTime, outTime, overtimeMinutes, unpaid, note }) => ({ date, status, inTime, outTime, overtimeMinutes, unpaid, note })), countingFor(rule, own));
  }

  /** A person's overtime for a month: what the punches show and whether the company pays it. */
  async overtimeOf(viewer: { id: string; canViewAll: boolean }, userId: string, month: string): Promise<OvertimeMonthDto> {
    if (!viewer.canViewAll && viewer.id !== userId) throw AppError.forbidden();
    const person = (await this.staff.all()).find((s) => s.id === userId);
    if (!person) throw AppError.notFound('No such staff member.');
    const [records, calendars, leave, adjusted] = await Promise.all([this.attendance.forUserMonth(userId, month), loadCalendars(this.settings, this.today()), this.leave?.forMonth(month), this.adjustments?.forUserMonth(userId, month)]);
    return this.overtimeFor(person, month, { records, calendars, leave: leave?.get(userId), adjusted: adjusted ?? [] });
  }

  /** One person's overtime from what the month's data already says. */
  private async overtimeFor(
    person: StaffRecord,
    month: string,
    data: { records: AttendanceRecord[]; calendars: Calendars; leave: Map<string, { type: string; fraction: 1 | 0.5; paid: boolean }> | undefined; adjusted: readonly DayAdjustment[] },
  ): Promise<OvertimeMonthDto> {
    const userId = person.id;
    const [rule, own] = await Promise.all([
      this.policies.on('overtime', lastDayOf(month), { employeeId: person.id, role: person.role, employmentType: person.employmentType }) as Promise<OvertimePolicy>,
      this.profiles?.find(userId).then((p) => p?.overtime ?? null) ?? Promise.resolve(null),
    ]);
    const ledger = await this.ledgerOf(person, month, data.records, data.calendars, data.leave, data.adjusted, { rule, own });
    const counting = countingFor(rule, own);
    const days = ledger
      .filter((d) => d.overtimeMinutes > 0 || d.rawOvertime > 0)
      .map((d) => ({
        date: d.date,
        minutes: d.overtimeMinutes,
        kind: d.kind,
        rawMinutes: d.rawOvertime,
        workedMinutes: d.workedMinutes,
        inTime: d.inTime,
        outTime: d.outTime,
        edited: d.edited,
        set: d.otSet,
      }));
    const byKind = { WORKING_DAY: 0, WEEKLY_OFF: 0, HOLIDAY: 0 };
    for (const d of ledger) byKind[d.kind] += d.overtimeMinutes;
    const eligible = overtimeEligibility(rule, own);
    const rate = eligible.rate;
    return {
      userId,
      month,
      allowed: rate !== null,
      ruleSummary:
        rate !== null
          ? `Overtime is paid ₹${rate} an hour after ${hoursText(rule.standardMinutes)} a day, and for every hour on a weekly off or holiday${countWords(counting)}.`
          : own?.type === 'NONE'
            ? 'Overtime is not paid for you. Hours are still shown so you can talk to HR.'
            : 'Overtime is not paid. Hours are still shown so you can talk to HR.',
      standardMinutes: rule.standardMinutes,
      ratePerHour: rate,
      graceMinutes: counting.graceMinutes ?? 0,
      stepMinutes: counting.stepMinutes ?? 1,
      byKind,
      totalMinutes: totalMinutes(byKind),
      days,
    };
  }

  /** Everyone's overtime for a month: who worked extra. Active staff only; the month's data is read once. */
  async overtimeSheet(month: string): Promise<OvertimeSheetDto> {
    const [records, calendars, staff, leave, adjusted] = await Promise.all([
      this.attendance.forMonth(month),
      loadCalendars(this.settings, this.today()),
      this.staff.all(),
      this.leave?.forMonth(month),
      this.adjustments?.forMonth(month),
    ]);
    const recordsBy = new Map<string, AttendanceRecord[]>();
    for (const r of records) recordsBy.set(r.userId, [...(recordsBy.get(r.userId) ?? []), r]);
    const adjustedBy = new Map<string, DayAdjustment[]>();
    for (const a of adjusted ?? []) adjustedBy.set(a.userId, [...(adjustedBy.get(a.userId) ?? []), a]);
    const rows = await Promise.all(
      staff
        .filter((s) => s.active)
        .map(async (s) => {
          const o = await this.overtimeFor(s, month, { records: recordsBy.get(s.id) ?? [], calendars, leave: leave?.get(s.id), adjusted: adjustedBy.get(s.id) ?? [] });
          return { userId: s.id, name: s.name, designation: s.designation, allowed: o.allowed, totalMinutes: o.totalMinutes, byKind: o.byKind, ratePerHour: o.ratePerHour ?? null };
        }),
    );
    return { month, rows: rows.filter((r) => r.totalMinutes > 0).sort((a, b) => b.totalMinutes - a.totalMinutes) };
  }

  /** One person's days for payroll (a settlement cut at the last working day). */
  async personDays(userId: string, month: string) {
    return (await this.forPerson({ id: userId, canViewAll: true }, userId, month)).days;
  }

  async forPerson(viewer: { id: string; canViewAll: boolean }, userId: string, month: string): Promise<DayLedgerDto> {
    if (!viewer.canViewAll && viewer.id !== userId) throw AppError.forbidden();
    const person = (await this.staff.all()).find((s) => s.id === userId);
    if (!person) throw AppError.notFound('No such staff member.');
    const [records, calendars, leave, adjusted] = await Promise.all([
      this.attendance.forUserMonth(userId, month),
      loadCalendars(this.settings, this.today()),
      this.leave?.forMonth(month),
      this.adjustments?.forUserMonth(userId, month),
    ]);
    const days = await this.ledgerOf(person, month, records, calendars, leave?.get(userId), adjusted ?? []);
    return { userId, name: person.name, month, days, summary: summarize(days) };
  }

  /** Everyone tracked, day by day, for each month the span touches; keyed by person, then date. */
  async daysBetween(from: string, to: string): Promise<Map<string, Map<string, PayDay>>> {
    const out = new Map<string, Map<string, PayDay>>();
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = nextMonthOf(m)) {
      for (const [userId, days] of (await this.build(m)).days) {
        const mine = out.get(userId) ?? new Map<string, PayDay>();
        for (const d of days) if (d.date >= from && d.date <= to) mine.set(d.date, d);
        out.set(userId, mine);
      }
    }
    return out;
  }

  /** Everyone tracked, day by day, for one month. */
  async daysOfMonth(month: string): Promise<Map<string, PayDay[]>> {
    return (await this.build(month)).days;
  }

  private async build(month: string): Promise<{ people: StaffRecord[]; days: Map<string, PayDay[]> }> {
    const [records, calendars, staff, leave, adjusted] = await Promise.all([
      this.attendance.forMonth(month),
      loadCalendars(this.settings, this.today()),
      this.staff.all(),
      this.leave?.forMonth(month),
      this.adjustments?.forMonth(month),
    ]);
    const adjustedBy = new Map<string, DayAdjustment[]>();
    for (const a of adjusted ?? []) adjustedBy.set(a.userId, [...(adjustedBy.get(a.userId) ?? []), a]);
    const byUser = new Map<string, AttendanceRecord[]>();
    for (const r of records) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
    const people = staff.filter((s) => s.attendanceType !== null && (s.active || byUser.has(s.id))).sort((a, b) => a.name.localeCompare(b.name));
    const days = new Map<string, PayDay[]>();
    for (const p of people) days.set(p.id, await this.ledgerOf(p, month, byUser.get(p.id) ?? [], calendars, leave?.get(p.id), adjustedBy.get(p.id) ?? []));
    return { people, days };
  }

  /** Everyone tracked, for one month (Admin/HR), and the input to payroll. */
  async forMonth(month: string): Promise<LedgerMonthDto> {
    const { people, days } = await this.build(month);
    return { month, rows: people.map((p) => ({ userId: p.id, name: p.name, summary: summarize(days.get(p.id) ?? []) })) };
  }
}

// ---- HR edits a day ----

/**
 * HR changes one person's day from Attendance: status (present, half day, absent, leave paid or
 * not, off), times and overtime. The edit is stored on its own, so the records stay as they were,
 * and payroll, the reports and the overtime page all read the day with the edit over it.
 */
export class DayAdjustUseCases {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly adjustments: DayAdjustmentRepositoryPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
    private readonly lock: PayrollLockPort | null = null,
  ) {}

  private async check(userId: string, date: string) {
    const member = (await this.staff.all()).find((s) => s.id === userId);
    if (!member || member.attendanceType === null) throw AppError.notFound('Employee not found.');
    if (date > this.clock.dateOf(this.clock.now())) throw AppError.badRequest('You cannot change a day that has not happened.');
    if (await this.lock?.isLocked(date.slice(0, 7), userId))
      throw AppError.conflict('Their payroll for that month is finalized, so its days cannot change. An Admin can reopen it.');
  }

  async set(actorId: string, userId: string, date: string, body: DayAdjustBodyDto): Promise<DayAdjustmentDto> {
    await this.check(userId, date);
    if (body.inTime && body.outTime === undefined && body.status === undefined && body.overtimeMinutes === undefined && body.unpaid === undefined && !body.note)
      throw AppError.badRequest('Change something about the day.');
    const before = await this.adjustments.find(userId, date);
    const next: DayAdjustment = {
      userId,
      date,
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.inTime !== undefined ? { inTime: body.inTime } : {}),
      ...(body.outTime !== undefined ? { outTime: body.outTime } : {}),
      ...(body.overtimeMinutes !== undefined ? { overtimeMinutes: body.overtimeMinutes } : {}),
      ...(body.unpaid !== undefined && body.status === 'LEAVE' ? { unpaid: body.unpaid } : {}),
      note: body.note?.trim() || null,
      byId: actorId,
      at: this.clock.now(),
    };
    await this.adjustments.save(next);
    await this.audit.record({ at: next.at, actorId, entity: 'attendanceDay', entityId: `${userId}:${date}`, action: before ? 'UPDATE' : 'CREATE', before, after: next, note: next.note });
    return this.dto(next);
  }

  /** Back to what the records say. */
  async clear(actorId: string, userId: string, date: string): Promise<void> {
    await this.check(userId, date);
    const before = await this.adjustments.find(userId, date);
    if (!before || !(await this.adjustments.remove(userId, date))) throw AppError.notFound('That day was not edited.');
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'attendanceDay', entityId: `${userId}:${date}`, action: 'DELETE', before, after: null, note: null });
  }

  async get(userId: string, date: string): Promise<DayAdjustmentDto | null> {
    const a = await this.adjustments.find(userId, date);
    return a ? this.dto(a) : null;
  }

  private dto(a: DayAdjustment): DayAdjustmentDto {
    return { userId: a.userId, date: a.date, ...(a.status ? { status: a.status } : {}), ...(a.inTime !== undefined ? { inTime: a.inTime } : {}), ...(a.outTime !== undefined ? { outTime: a.outTime } : {}), ...(a.overtimeMinutes !== undefined ? { overtimeMinutes: a.overtimeMinutes } : {}), ...(a.unpaid !== undefined ? { unpaid: a.unpaid } : {}), note: a.note, at: a.at.toISOString() };
  }
}

// ---- corrections ----

export class RegularizationUseCases {
  constructor(
    private readonly regs: RegularizationRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly setDay: SetDayUseCase,
    private readonly people: PeopleNamesPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
  ) {}

  /**
   * Who may decide: anyone who edits everyone's attendance, or the team lead of the person's team
   * (same role, lead flag) — never the person themselves.
   */
  private canDecide(viewer: Viewer & { canEditAll: boolean }, requester: StaffRecord | undefined): boolean {
    if (!requester || viewer.id === requester.id) return false;
    return viewer.canEditAll || (viewer.isLead === true && viewer.role === requester.role);
  }

  private async toDtos(rows: Regularization[], viewer: Viewer & { canEditAll: boolean }): Promise<RegularizationDto[]> {
    const staff = new Map((await this.staff.all()).map((s) => [s.id, s]));
    const names = await this.people.names([...new Set(rows.map((r) => r.decidedById).filter((x): x is string => !!x))]);
    return rows
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((r) => ({
        id: r.id,
        userId: r.userId,
        userName: staff.get(r.userId)?.name ?? 'Someone',
        date: r.date,
        inAt: r.inAt.toISOString(),
        outAt: r.outAt?.toISOString() ?? null,
        reason: r.reason,
        status: r.status,
        before: { inAt: r.before.inAt?.toISOString() ?? null, outAt: r.before.outAt?.toISOString() ?? null },
        decidedByName: r.decidedById ? (names.get(r.decidedById) ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        createdAt: r.createdAt.toISOString(),
        canDecide: r.status === 'PENDING' && this.canDecide(viewer, staff.get(r.userId)),
      }));
  }

  async request(viewer: Viewer & { canEditAll: boolean }, body: RequestRegularizationBodyDto): Promise<RegularizationDto> {
    const me = (await this.staff.all()).find((s) => s.id === viewer.id);
    if (!me || me.attendanceType === null) throw AppError.forbidden('Your attendance is not tracked.');
    const now = this.clock.now();
    const today = this.clock.dateOf(now);
    if (body.date > today) throw AppError.badRequest('You cannot correct a day that has not happened.');
    const inAt = new Date(body.inAt);
    const outAt = body.outAt ? new Date(body.outAt) : null;
    const problems: Array<{ path: string[]; message: string }> = [];
    if (this.clock.dateOf(inAt) !== body.date) problems.push({ path: ['inAt'], message: `Must be on ${body.date}` });
    if (outAt && this.clock.dateOf(outAt) !== body.date) problems.push({ path: ['outAt'], message: `Must be on ${body.date}` });
    if (outAt && outAt < inAt) problems.push({ path: ['outAt'], message: 'Must be after the in-time' });
    if (problems.length) throw AppError.badRequest('That day is not valid.', problems);
    const open = await this.regs.list({ userIds: [me.id], status: 'PENDING' });
    if (open.some((r) => r.date === body.date)) throw AppError.conflict('You already asked to correct that day; wait for a decision or cancel it.');

    const existing = await this.attendance.find(me.id, body.date);
    const created = await this.regs.create({
      userId: me.id,
      date: body.date,
      inAt,
      outAt,
      reason: body.reason,
      status: 'PENDING',
      before: { inAt: existing?.inAt ?? null, outAt: existing?.outAt ?? null },
      decidedById: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: now,
    });
    return (await this.toDtos([created], viewer))[0]!;
  }

  async list(viewer: Viewer & { canEditAll: boolean }, view: 'mine' | 'inbox', status?: Regularization['status']): Promise<RegularizationDto[]> {
    if (view === 'mine') return this.toDtos(await this.regs.list({ userIds: [viewer.id], status }), viewer);
    const staff = await this.staff.all();
    const mine = staff.filter((s) => this.canDecide(viewer, s)).map((s) => s.id);
    if (mine.length === 0) return [];
    return this.toDtos(await this.regs.list({ userIds: mine, status }), viewer);
  }

  async decide(viewer: Viewer & { canEditAll: boolean }, id: string, decision: 'APPROVE' | 'REJECT', note: string | null): Promise<RegularizationDto> {
    const r = await this.regs.find(id);
    if (!r) throw AppError.notFound('No such request.');
    const requester = (await this.staff.all()).find((s) => s.id === r.userId);
    if (!this.canDecide(viewer, requester)) throw AppError.forbidden('You cannot decide this request.');
    if (r.status !== 'PENDING') throw AppError.conflict('This request was already decided.');

    if (decision === 'APPROVE')
      // The same path as Admin/HR correcting a day: same checks, marked corrected with who did it.
      await this.setDay.execute(viewer, r.userId, r.date, {
        inAt: r.inAt.toISOString(),
        outAt: r.outAt?.toISOString() ?? null,
        note: `Correction approved: ${r.reason}`.slice(0, 300),
      });
    const at = this.clock.now();
    const done = await this.regs.decide(id, decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', viewer.id, at, note);
    if (!done) throw AppError.conflict('This request was already decided.');
    await this.audit.record({
      at,
      actorId: viewer.id,
      entity: 'regularization',
      entityId: id,
      action: done.status,
      before: { date: r.date, inAt: r.before.inAt, outAt: r.before.outAt },
      after: decision === 'APPROVE' ? { inAt: r.inAt, outAt: r.outAt } : null,
      note,
    });
    return (await this.toDtos([done], viewer))[0]!;
  }

  async cancel(viewer: Viewer & { canEditAll: boolean }, id: string): Promise<RegularizationDto> {
    const r = await this.regs.find(id);
    if (!r || r.userId !== viewer.id) throw AppError.notFound('No such request.');
    const done = await this.regs.decide(id, 'CANCELLED', viewer.id, this.clock.now(), null);
    if (!done) throw AppError.conflict('This request was already decided.');
    return (await this.toDtos([done], viewer))[0]!;
  }
}
