/**
 * The day ledger: what each day of a person's month was, from the punches, their weekly off,
 * holidays and the attendance rules. Payroll reads only this, so every rule about lateness, half
 * days or missed check-outs lives here, in one place, with tests.
 *
 * Times are MINUTES SINCE LOCAL MIDNIGHT on the day (the caller converts with the business clock),
 * so this stays free of timezones.
 */

export interface AttendanceRules {
  /** The shift's name, for the Shifts table. */
  name: string;
  /** `HH:MM` the day starts; used for late marks. */
  shiftStart: string;
  /** `HH:MM` the shift ends, or null; shown, not used in the maths. */
  shiftEnd: string | null;
  /** Unpaid break in minutes; shown, not used in the maths. */
  breakMinutes: number;
  /** Count the day against the shift: full day = end − start − break, the break is not work, early exits are marked. */
  useShiftHours: boolean;
  /** Minutes after the start that still count as on time. */
  graceMinutes: number;
  /** Hours worked for a full day; 0 = any punch is a full day. */
  fullDayHours: number;
  /** Hours worked for a half day (below it: absent); 0 = anything short of full is a half day. */
  halfDayHours: number;
  /** Every Nth late mark in a month turns that day into a half day; 0 = late marks cost nothing. */
  lateMarksPerHalfDay: number;
  /** A past day checked in but never out counts as. */
  missingCheckout: 'FULL' | 'HALF';
}

/** How the business has always worked: a check-in is a full day. */
export const DEFAULT_ATTENDANCE_RULES: AttendanceRules = {
  name: 'General',
  shiftStart: '10:00',
  shiftEnd: null,
  breakMinutes: 0,
  useShiftHours: false,
  graceMinutes: 15,
  fullDayHours: 0,
  halfDayHours: 0,
  lateMarksPerHalfDay: 0,
  missingCheckout: 'FULL',
};

export type LedgerStatus = 'PRESENT' | 'HALF_DAY' | 'ABSENT' | 'WEEKLY_OFF' | 'HOLIDAY' | 'LEAVE' | 'FUTURE';

export interface DayInput {
  date: string;
  weeklyOff: boolean;
  /** Holiday name, or null. */
  holiday: string | null;
  /** The punch, or null. `outMin` null = no check-out. */
  punch: { inMin: number; outMin: number | null } | null;
  /** Leave taken this day (Phase 3): fraction 1 or 0.5, paid or not. */
  leave?: { type: string; fraction: 1 | 0.5; paid: boolean } | null | undefined;
}

export interface LedgerDay {
  date: string;
  status: LedgerStatus;
  /** Share of the day paid: 1, 0.5 or 0. Weekly offs and holidays are paid days. */
  paid: number;
  /** Share of a working day lost to loss of pay (absent, half day, unpaid leave). */
  lop: number;
  /** A working day (not a weekly off or holiday). */
  working: boolean;
  late: boolean;
  /** Left before the shift ended (only with `useShiftHours`); shown, no pay effect. */
  leftEarly: boolean;
  workedMinutes: number | null;
  /** Worked on a weekly off or holiday (comp-off material). */
  onOffDay: boolean;
  holiday: string | null;
  leaveType: string | null;
  /** Plain words: why this status. */
  reason: string;
}

const hm = (text: string): number => {
  const [h, m] = text.split(':').map(Number) as [number, number];
  return h * 60 + m;
};
const hours = (min: number): string => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`;

const clockText = (min: number): string => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** What a shift expects: its length without the break, and half of it for a half day (unless HR set their own). */
function shiftHours(r: AttendanceRules): { full: number; half: number } {
  const full = Math.max(0, hm(r.shiftEnd!) - hm(r.shiftStart) - r.breakMinutes);
  return { full, half: r.halfDayHours > 0 ? r.halfDayHours * 60 : Math.floor(full / 2) };
}

/** One day, before month-level rules (late marks) are applied. */
export function resolveDay(d: DayInput, rules: AttendanceRules, today: string): LedgerDay {
  const off = d.weeklyOff || d.holiday !== null;
  const base = {
    date: d.date,
    working: !off,
    late: false,
    leftEarly: false,
    workedMinutes: null as number | null,
    onOffDay: false,
    holiday: d.holiday,
    leaveType: null as string | null,
  };

  // Half a day on leave: the other half is worked (a check-in) or lost.
  if (d.leave && d.leave.fraction === 0.5 && !off) {
    const leavePaid = d.leave.paid ? 0.5 : 0;
    const workPaid = d.punch ? 0.5 : 0;
    const paid = leavePaid + workPaid;
    return {
      ...base,
      status: 'LEAVE',
      paid,
      lop: 1 - paid,
      leaveType: d.leave.type,
      workedMinutes: d.punch && d.punch.outMin !== null ? Math.max(0, d.punch.outMin - d.punch.inMin) : null,
      reason: `Half day ${d.leave.paid ? 'paid' : 'unpaid'} leave (${d.leave.type}); other half ${d.punch ? 'worked' : 'absent'}`,
    };
  }

  if (d.punch) {
    const late = !off && d.punch.inMin > hm(rules.shiftStart) + rules.graceMinutes;
    const past = d.date < today;
    const shift = rules.useShiftHours && rules.shiftEnd ? shiftHours(rules) : null;
    const span = d.punch.outMin === null ? null : Math.max(0, d.punch.outMin - d.punch.inMin);
    // With shift hours the break is not work, when they stayed longer than the break.
    const worked = span === null ? null : shift && span > rules.breakMinutes ? span - rules.breakMinutes : span;
    if (off)
      return { ...base, status: 'PRESENT', paid: 1, lop: 0, onOffDay: true, workedMinutes: worked, reason: `Worked on ${d.holiday ?? 'a weekly off'}` };
    let status: LedgerStatus = 'PRESENT';
    let reason = 'Checked in';
    if (worked === null) {
      if (past && rules.missingCheckout === 'HALF') {
        status = 'HALF_DAY';
        reason = 'No check-out: counted as a half day';
      } else if (past) reason = 'No check-out: counted as a full day';
    } else if (shift && worked < shift.full) {
      if (worked < shift.half) {
        status = 'ABSENT';
        reason = `Worked ${hours(worked)}, under the ${hours(shift.half)} for a half day of this shift`;
      } else {
        status = 'HALF_DAY';
        reason = `Worked ${hours(worked)} of the ${hours(shift.full)} shift`;
      }
    } else if (!shift && rules.fullDayHours > 0 && worked < rules.fullDayHours * 60) {
      if (rules.halfDayHours > 0 && worked < rules.halfDayHours * 60) {
        status = 'ABSENT';
        reason = `Worked ${hours(worked)}, under the ${rules.halfDayHours}h for a half day`;
      } else {
        status = 'HALF_DAY';
        reason = `Worked ${hours(worked)}, under the ${rules.fullDayHours}h for a full day`;
      }
    } else reason = shift ? `Worked ${hours(worked)} of the ${hours(shift.full)} shift` : `Worked ${hours(worked)}`;
    const leftEarly = !!shift && d.punch.outMin !== null && d.punch.outMin < hm(rules.shiftEnd!) - rules.graceMinutes;
    if (leftEarly) reason += `; left ${clockText(d.punch.outMin!)}, shift ends ${rules.shiftEnd}`;
    const paid = status === 'PRESENT' ? 1 : status === 'HALF_DAY' ? 0.5 : 0;
    return { ...base, status, paid, lop: 1 - paid, late, leftEarly, workedMinutes: worked, reason: late ? `${reason}; late` : reason };
  }

  if (d.leave && !off) {
    const lop = d.leave.paid ? 0 : 1;
    return {
      ...base,
      status: 'LEAVE',
      paid: 1 - lop,
      lop,
      leaveType: d.leave.type,
      reason: `${d.leave.paid ? 'Paid' : 'Unpaid'} leave (${d.leave.type})`,
    };
  }
  if (d.holiday) return { ...base, status: 'HOLIDAY', paid: 1, lop: 0, reason: d.holiday };
  if (d.weeklyOff) return { ...base, status: 'WEEKLY_OFF', paid: 1, lop: 0, reason: 'Weekly off' };
  if (d.date >= today) return { ...base, status: 'FUTURE', paid: 0, lop: 0, reason: d.date === today ? 'Today, not checked in yet' : 'Not yet' };
  return { ...base, status: 'ABSENT', paid: 0, lop: 1, reason: 'No check-in' };
}

/** Every Nth late day of the month (on a full day) becomes a half day. */
export function applyLateMarks(days: LedgerDay[], rules: AttendanceRules): LedgerDay[] {
  if (rules.lateMarksPerHalfDay <= 0) return days;
  let count = 0;
  return days.map((d) => {
    if (!d.late) return d;
    count++;
    if (count % rules.lateMarksPerHalfDay !== 0 || d.status !== 'PRESENT') return d;
    return { ...d, status: 'HALF_DAY', paid: 0.5, lop: 0.5, reason: `${d.reason}; late mark ${count}: every ${rules.lateMarksPerHalfDay} late marks cost a half day` };
  });
}

export function buildLedger(inputs: DayInput[], rules: AttendanceRules, today: string): LedgerDay[] {
  return applyLateMarks(
    inputs.map((d) => resolveDay(d, rules, today)),
    rules,
  );
}

export interface LedgerSummary {
  days: number;
  workingDays: number;
  present: number;
  halfDays: number;
  absent: number;
  weeklyOffs: number;
  holidays: number;
  leave: number;
  late: number;
  /** Working days lost to loss of pay, in day units (half days count 0.5). */
  lopDays: number;
  /** Days paid out of the whole month (calendar days − LOP). */
  paidDays: number;
}

export function summarize(days: LedgerDay[]): LedgerSummary {
  const count = (s: LedgerStatus) => days.filter((d) => d.status === s).length;
  const lop = days.reduce((s, d) => s + d.lop, 0);
  return {
    days: days.length,
    workingDays: days.filter((d) => d.working).length,
    present: count('PRESENT'),
    halfDays: count('HALF_DAY'),
    absent: count('ABSENT'),
    weeklyOffs: count('WEEKLY_OFF'),
    holidays: count('HOLIDAY'),
    leave: count('LEAVE'),
    late: days.filter((d) => d.late).length,
    lopDays: lop,
    paidDays: days.length - lop - count('FUTURE'),
  };
}

/** Checks a `HH:MM` text. */
export const isClock = (s: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
