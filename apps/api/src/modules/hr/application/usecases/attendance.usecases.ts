import type {
  AttendanceDayDto,
  AttendanceMonthDto,
  BoardDto,
  CheckInBodyDto,
  RangeDto,
  SetDayBodyDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { addDays } from '@/shared/time/businessDate.js';
import { datesOfMonth } from '@/shared/time/weeklyOff.js';
import type { AttendanceRecord, NewAttendance } from '../../domain/hr.entity.js';
import type {
  PayrollLockPort,
  AttendanceRepositoryPort,
  HrSettingsPort,
  StaffDirectoryPort,
  StaffRecord,
  RemovedDayRepositoryPort,
} from '../../domain/ports.js';
import type { PayDay } from '../../engine/index.js';
import { dayView, loadCalendars } from '../services/attendanceCalendar.js';
import type { BusinessClock } from '../services/clock.js';

export interface Viewer {
  id: string;
  role: 'ADMIN' | 'HR' | string;
  isLead?: boolean | undefined;
}
const isHr = (v: Viewer) => v.role === 'ADMIN' || v.role === 'HR';

async function staffMember(
  staff: StaffDirectoryPort,
  id: string,
): Promise<StaffRecord | undefined> {
  return (await staff.all()).find((s) => s.id === id);
}

/** A person's month: every calendar day, what happened on it, and the totals. */
export async function buildMonth(
  member: StaffRecord,
  month: string,
  records: AttendanceRecord[],
  settings: HrSettingsPort,
  clock: BusinessClock,
): Promise<AttendanceMonthDto> {
  const today = clock.dateOf(clock.now());
  const calendar = (await loadCalendars(settings, today)).of(member);
  const byDate = new Map(records.map((r) => [r.date, r]));
  const days = datesOfMonth(month).map((d) => dayView(d, byDate.get(d), calendar, today));
  return {
    userId: member.id,
    name: member.name,
    month,
    workingDays: calendar.workingDates(month).length,
    presentDays: days.filter((d) => d.status === 'PRESENT').length,
    missingOutDays: days.filter((d) => d.missingOut).length,
    days,
  };
}

function resolveMonth(month: string | undefined, clock: BusinessClock): string {
  return month ?? clock.dateOf(clock.now()).slice(0, 7);
}

const MAX_FUTURE_SKEW_MS = 5 * 60_000;
const MAX_OFFLINE_AGE_MS = 36 * 60 * 60_000;

function resolvePunchTime(now: Date, capturedAt?: string): Date {
  if (!capturedAt) return now;
  const parsed = new Date(capturedAt);
  if (Number.isNaN(parsed.getTime())) {
    throw AppError.badRequest('Invalid capture timestamp.');
  }
  if (parsed.getTime() > now.getTime() + MAX_FUTURE_SKEW_MS) {
    throw AppError.badRequest('Punch time cannot be in the future.');
  }
  if (parsed.getTime() < now.getTime() - MAX_OFFLINE_AGE_MS) {
    throw AppError.badRequest('Offline punch is older than 36 hours.');
  }
  return parsed;
}

/** GPS check-in from the app; accepts offline `capturedAt` within [-36h, +5m] of server clock. */
export class CheckInUseCase {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly settings: HrSettingsPort,
    private readonly clock: BusinessClock,
  ) {}

  async execute(actor: Viewer, input: CheckInBodyDto): Promise<AttendanceDayDto> {
    const me = await mustBeGpsStaff(this.staff, actor.id);
    const now = this.clock.now();
    const punchAt = resolvePunchTime(now, input.capturedAt);
    const date = this.clock.dateOf(punchAt);
    const { record } = await this.attendance.checkIn({
      userId: me.id,
      date,
      inAt: punchAt,
      outAt: null,
      method: 'GPS',
      inLocation: input.location ?? null,
      outLocation: null,
    });
    return dayView(
      date,
      record,
      (await loadCalendars(this.settings)).of(me),
      this.clock.dateOf(now),
    );
  }
}

export class CheckOutUseCase {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly settings: HrSettingsPort,
    private readonly clock: BusinessClock,
  ) {}

  async execute(actor: Viewer, input: CheckInBodyDto): Promise<AttendanceDayDto> {
    const me = await mustBeGpsStaff(this.staff, actor.id);
    const now = this.clock.now();
    const punchAt = resolvePunchTime(now, input.capturedAt);
    const date = this.clock.dateOf(punchAt);
    const record = await this.attendance.checkOut(me.id, date, punchAt, input.location ?? null);
    if (!record) throw AppError.conflict('Check in first.');
    return dayView(
      date,
      record,
      (await loadCalendars(this.settings)).of(me),
      this.clock.dateOf(now),
    );
  }
}

async function mustBeGpsStaff(staff: StaffDirectoryPort, id: string): Promise<StaffRecord> {
  const me = await staffMember(staff, id);
  if (!me || !me.active) throw AppError.forbidden('Your account is not active.');
  if (me.attendanceType !== 'GPS')
    throw AppError.forbidden('Your attendance is recorded by the biometric device.');
  return me;
}

/** The caller's own month (the app's calendar) — and today's state for the check-in button. */
export class MyMonthUseCase {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly settings: HrSettingsPort,
    private readonly clock: BusinessClock,
  ) {}

  async execute(actor: Viewer, month?: string): Promise<AttendanceMonthDto> {
    const me = await staffMember(this.staff, actor.id);
    if (!me || me.attendanceType === null) throw AppError.notFound('No attendance for you.');
    const m = resolveMonth(month, this.clock);
    return buildMonth(
      me,
      m,
      await this.attendance.forUserMonth(me.id, m),
      this.settings,
      this.clock,
    );
  }
}

/** Admin/HR open anyone's month. Everyone else gets only their own (anyone else's is "not found"). */
export class UserMonthUseCase {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly settings: HrSettingsPort,
    private readonly clock: BusinessClock,
  ) {}

  async execute(viewer: Viewer, userId: string, month?: string): Promise<AttendanceMonthDto> {
    if (!isHr(viewer) && viewer.id !== userId) throw AppError.notFound('Employee not found.');
    const member = await staffMember(this.staff, userId);
    if (!member || member.attendanceType === null) throw AppError.notFound('Employee not found.');
    const m = resolveMonth(month, this.clock);
    return buildMonth(
      member,
      m,
      await this.attendance.forUserMonth(userId, m),
      this.settings,
      this.clock,
    );
  }
}

/** Every person's days as payroll counts them (HR's edits and the overtime over the records). */
export interface DaysBetween {
  daysBetween(from: string, to: string): Promise<Map<string, Map<string, PayDay>>>;
}

const ledgerOf = (d: PayDay | undefined) =>
  d
    ? {
        status: d.status,
        inTime: d.inTime,
        outTime: d.outTime,
        workedMinutes: d.workedMinutes,
        overtimeMinutes: d.overtimeMinutes,
        rawOvertime: d.rawOvertime,
        overtimeSet: d.otSet,
        edited: d.edited,
        note: d.note,
        leaveType: d.leaveType,
        original: d.original,
      }
    : null;

/** Everyone's day at a glance (Admin/HR). */
export class BoardUseCase {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly settings: HrSettingsPort,
    private readonly clock: BusinessClock,
    private readonly days: DaysBetween | null = null,
  ) {}

  async execute(date?: string): Promise<BoardDto> {
    const today = this.clock.dateOf(this.clock.now());
    const day = date ?? today;
    const calendars = await loadCalendars(this.settings, today);
    const calendar = calendars.company;
    const records = new Map((await this.attendance.forDate(day)).map((r) => [r.userId, r]));
    const people = (await this.staff.all()).filter((s) => s.active && s.attendanceType !== null);
    const ledger = (await this.days?.daysBetween(day, day)) ?? null;
    const items = people.map((p) => ({
      userId: p.id,
      name: p.name,
      designation: p.designation,
      attendanceType: p.attendanceType!,
      day: dayView(day, records.get(p.id), calendars.of(p), today),
      ledger: ledgerOf(ledger?.get(p.id)?.get(day)),
    }));
    // With the ledger, HR's edits decide the counts; without it, the records do.
    const count = (s: string, fallback: () => number) => (ledger ? items.filter((i) => i.ledger?.status === s).length : fallback());
    return {
      date: day,
      offDay: calendar.isNonWorking(day),
      counts: {
        present: count('PRESENT', () => items.filter((i) => i.day.status === 'PRESENT').length),
        absent: count('ABSENT', () => items.filter((i) => i.day.status === 'ABSENT').length),
        missingOut: items.filter((i) => i.day.missingOut).length,
        ...(ledger ? { halfDay: count('HALF_DAY', () => 0), leave: count('LEAVE', () => 0), overtimeMinutes: items.reduce((n, i) => n + (i.ledger?.overtimeMinutes ?? 0), 0) } : {}),
      },
      items,
    };
  }
}

/** Everyone's attendance over a span of days, one row per person (Admin/HR). */
export class RangeUseCase {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly settings: HrSettingsPort,
    private readonly clock: BusinessClock,
    private readonly ledger: DaysBetween | null = null,
  ) {}

  async execute(from: string, to: string): Promise<RangeDto> {
    const today = this.clock.dateOf(this.clock.now());
    const calendars = await loadCalendars(this.settings, today);
    const calendar = calendars.company;
    const dates: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
    const byUser = new Map<string, Map<string, AttendanceRecord>>();
    for (const r of await this.attendance.forRange(from, to)) {
      const m = byUser.get(r.userId) ?? new Map<string, AttendanceRecord>();
      m.set(r.date, r);
      byUser.set(r.userId, m);
    }
    const people = (await this.staff.all()).filter((s) => s.active && s.attendanceType !== null);
    const edited = (await this.ledger?.daysBetween(from, to)) ?? null;
    const items = people.map((p) => {
      const mine = byUser.get(p.id);
      const led = edited?.get(p.id);
      const ledDays = led ? dates.map((d) => led.get(d)).filter((d): d is PayDay => !!d) : [];
      const days = dates.map((d) => dayView(d, mine?.get(d), calendars.of(p), today));
      const workedMinutes = days.reduce(
        (sum, d) =>
          d.inAt && d.outAt
            ? sum + Math.max(0, Math.round((Date.parse(d.outAt) - Date.parse(d.inAt)) / 60_000))
            : sum,
        0,
      );
      return {
        userId: p.id,
        name: p.name,
        designation: p.designation,
        attendanceType: p.attendanceType!,
        present: led ? ledDays.filter((d) => d.status === 'PRESENT').length : days.filter((d) => d.status === 'PRESENT').length,
        absent: led ? ledDays.filter((d) => d.status === 'ABSENT').length : days.filter((d) => d.status === 'ABSENT').length,
        off: led ? ledDays.filter((d) => d.status === 'WEEKLY_OFF' || d.status === 'HOLIDAY').length : days.filter((d) => d.status === 'OFF').length,
        missingOut: days.filter((d) => d.missingOut).length,
        workedMinutes,
        ...(led ? { halfDay: ledDays.filter((d) => d.status === 'HALF_DAY').length, leave: ledDays.filter((d) => d.status === 'LEAVE').length, paidDays: ledDays.reduce((n, d) => n + (d.status === 'FUTURE' ? 0 : d.paid), 0), lopDays: ledDays.reduce((n, d) => n + (d.status === 'FUTURE' ? 0 : d.lop), 0), overtimeMinutes: ledDays.reduce((n, d) => n + d.overtimeMinutes, 0) } : {}),
      };
    });
    return {
      from,
      to,
      workingDays: dates.filter((d) => d <= today && !calendar.isNonWorking(d)).length,
      items,
    };
  }
}

/** Admin/HR record or correct one person's day (the simulated biometric punch, or a fix). */
export class SetDayUseCase {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly settings: HrSettingsPort,
    private readonly clock: BusinessClock,
    private readonly lock: PayrollLockPort | null = null,
    /** Told after HR's change is saved (not awaited: it must not slow or fail the save). */
    private readonly changed: ((userId: string, date: string) => void) | null = null,
    private readonly removed: RemovedDayRepositoryPort | null = null,
  ) {}

  async execute(
    actor: Viewer,
    userId: string,
    date: string,
    input: SetDayBodyDto,
  ): Promise<AttendanceDayDto> {
    const member = await staffMember(this.staff, userId);
    if (!member || member.attendanceType === null) throw AppError.notFound('Employee not found.');
    const now = this.clock.now();
    const today = this.clock.dateOf(now);
    if (date > today) throw AppError.badRequest('You cannot record a day that has not happened.');
    if (await this.lock?.isLocked(date.slice(0, 7), userId))
      throw AppError.conflict('Their payroll for that month is finalized, so its days cannot change. An Admin can reopen it.');

    const inAt = new Date(input.inAt);
    const outAt = input.outAt ? new Date(input.outAt) : null;
    const problems: Array<{ path: string[]; message: string }> = [];
    if (this.clock.dateOf(inAt) !== date)
      problems.push({ path: ['inAt'], message: `Must be on ${date}` });
    if (outAt && this.clock.dateOf(outAt) !== date)
      problems.push({ path: ['outAt'], message: `Must be on ${date}` });
    if (outAt && outAt < inAt)
      problems.push({ path: ['outAt'], message: 'Must be after the in-time' });
    if (problems.length > 0) throw AppError.badRequest('That day is not valid.', problems);

    const record = await this.attendance.setDay({
      userId,
      date,
      inAt,
      outAt,
      method: member.attendanceType === 'GPS' ? 'MANUAL' : 'BIOMETRIC_SIM',
      byId: actor.id,
      note: input.note ?? null,
      at: now,
    });
    await this.removed?.clear(userId, date);
    this.changed?.(userId, date);
    return dayView(date, record, (await loadCalendars(this.settings)).of(member), today);
  }
}

export class DeleteDayUseCase {
  constructor(
    private readonly attendance: AttendanceRepositoryPort,
    private readonly lock: PayrollLockPort | null = null,
    private readonly changed: ((userId: string, date: string) => void) | null = null,
    private readonly removed: RemovedDayRepositoryPort | null = null,
  ) {}

  async execute(userId: string, date: string): Promise<void> {
    if (await this.lock?.isLocked(date.slice(0, 7), userId))
      throw AppError.conflict('Their payroll for that month is finalized, so its days cannot change. An Admin can reopen it.');
    if (!(await this.attendance.deleteDay(userId, date)))
      throw AppError.notFound('Nothing recorded for that day.');
    await this.removed?.add(userId, date);
    this.changed?.(userId, date);
  }
}

/** A small, stable hash: the same person and day always give the same "random" numbers. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const SILIGURI = { lat: 26.7271, lng: 88.3953 };
const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * DEMO DATA. Fills the last N days (not today) with believable attendance for everyone tracked:
 * about 9 in 10 working days present, in around 9:00, out around 18:00, now and then no out-time.
 * Deterministic and additive — it never overwrites a day that already exists, so running it twice
 * changes nothing. Real punches (biometric device, GPS) replace it later.
 */
export class SimulateAttendanceUseCase {
  constructor(
    private readonly staff: StaffDirectoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly settings: HrSettingsPort,
    private readonly clock: BusinessClock,
  ) {}

  async execute(days: number): Promise<{ created: number; skipped: number }> {
    const calendars = await loadCalendars(this.settings);
    const today = this.clock.dateOf(this.clock.now());
    const people = (await this.staff.all()).filter((s) => s.active && s.attendanceType !== null);

    const records: NewAttendance[] = [];
    for (let back = 1; back <= days; back++) {
      const date = addDays(today, -back);
      for (const p of people) {
        if (calendars.of(p).isNonWorking(date)) continue;
        const h = hash(`${p.id}:${date}`);
        if (h % 10 === 0) continue; // absent
        const inMin = 9 * 60 + ((h >>> 4) % 41) - 10; // 08:50 – 09:30
        const outMin = 18 * 60 + ((h >>> 12) % 61) - 15; // 17:45 – 18:45
        const gps = p.attendanceType === 'GPS';
        const where = (jitter: number) => ({
          lat: SILIGURI.lat + (((h >>> jitter) % 200) - 100) / 10_000,
          lng: SILIGURI.lng + (((h >>> (jitter + 3)) % 200) - 100) / 10_000,
          accuracy: 20,
        });
        records.push({
          userId: p.id,
          date,
          inAt: this.clock.at(date, hhmm(inMin)),
          outAt: h % 17 === 0 ? null : this.clock.at(date, hhmm(outMin)),
          method: gps ? 'GPS' : 'BIOMETRIC_SIM',
          inLocation: gps ? where(2) : null,
          outLocation: gps && h % 17 !== 0 ? where(5) : null,
        });
      }
    }
    const created = await this.attendance.insertMissing(records);
    return { created, skipped: records.length - created };
  }
}
