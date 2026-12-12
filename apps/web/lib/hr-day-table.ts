import type { DayOverrideDto, PayslipDayRowDto } from '@vastu/contracts';

/** The day table of a draft payslip: what HR can change by hand, and what the totals become. */

export type DayStatus = PayslipDayRowDto['status'];

export const STATUS_LABEL: Record<DayStatus, string> = {
  PRESENT: 'Present',
  HALF_DAY: 'Half day',
  ABSENT: 'Absent',
  WEEKLY_OFF: 'Weekly off',
  HOLIDAY: 'Holiday',
  LEAVE: 'Leave',
  FUTURE: 'Not yet',
};

/** What HR can set a day to. */
export const STATUS_CHOICES = ['PRESENT', 'HALF_DAY', 'ABSENT', 'WEEKLY_OFF', 'HOLIDAY', 'LEAVE'] as const;

/** Share of a day paid and lost to loss of pay, for a status HR sets. Same as payroll uses. */
const SHARE: Record<Exclude<DayStatus, 'FUTURE'>, [number, number]> = {
  PRESENT: [1, 0],
  HALF_DAY: [0.5, 0.5],
  ABSENT: [0, 1],
  WEEKLY_OFF: [1, 0],
  HOLIDAY: [1, 0],
  LEAVE: [1, 0],
};

/** One hand edit of a day: only the fields touched. */
export interface DayEdit {
  status?: DayStatus;
  inTime?: string | null;
  outTime?: string | null;
  overtimeMinutes?: number;
  note?: string | null;
}
/** `RESET` takes a day back to what the attendance records say. */
export type DayEdits = Record<string, DayEdit | 'RESET'>;

const clock = (t: string) => {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return h * 60 + m;
};

/** Minutes from in to out; an out before the in is the next morning. Null when either is missing. */
export function spanMinutes(inTime: string | null, outTime: string | null): number | null {
  if (!inTime || !outTime) return null;
  const a = clock(inTime);
  const b = clock(outTime);
  return b >= a ? b - a : b + 1440 - a;
}

/** Overtime a day's hours give: beyond the standard day on a working day, every hour on a day off. */
export function overtimeFromHours(row: Pick<PayslipDayRowDto, 'status' | 'working'>, worked: number | null, rule: Counting): number {
  if (worked === null || worked <= 0 || row.status === 'ABSENT' || row.status === 'FUTURE') return 0;
  const c = typeof rule === 'number' ? { standardMinutes: rule } : rule;
  const raw = row.working ? Math.max(0, worked - c.standardMinutes) : worked;
  return roundOvertime(raw, c.graceMinutes, c.stepMinutes);
}

/** The standard day alone, or with the grace and block the company counts overtime in. */
export type Counting = number | { standardMinutes: number; graceMinutes?: number | undefined; stepMinutes?: number | undefined };

/**
 * Overtime of the grace or less is nothing; otherwise whole blocks count and the leftover is one
 * more block only when it is more than the grace (block 60, grace 15: 1h15 is 1h, 1h16 is 2h).
 * The same rule as the API's.
 */
export function roundOvertime(minutes: number, graceMinutes = 0, stepMinutes = 1): number {
  if (minutes <= Math.max(0, graceMinutes)) return 0;
  const step = Math.max(1, Math.floor(stepMinutes));
  const whole = Math.floor(minutes / step) * step;
  return minutes - whole > Math.max(0, graceMinutes) ? whole + step : whole;
}

/** The row as the table shows it once the local edit is applied. */
export function viewRow(row: PayslipDayRowDto, edit: DayEdit | 'RESET' | undefined, standardMinutes: Counting): PayslipDayRowDto {
  if (edit === 'RESET') {
    if (!row.original) return row;
    const o = row.original;
    const [paid, lop] = o.status === 'FUTURE' ? [0, 0] : SHARE[o.status];
    const worked = spanMinutes(o.inTime, o.outTime);
    return { ...row, status: o.status, inTime: o.inTime, outTime: o.outTime, workedMinutes: worked ?? row.workedMinutes, overtimeMinutes: o.overtimeMinutes, overtimeSet: false, paid, lop, edited: false, note: null, original: null };
  }
  if (!edit) return row;
  const status = edit.status ?? row.status;
  const [paid, lop] = status !== row.status && status !== 'FUTURE' ? SHARE[status] : [row.paid, row.lop];
  const inTime = edit.inTime !== undefined ? edit.inTime : row.inTime;
  const outTime = edit.outTime !== undefined ? edit.outTime : row.outTime;
  const timesTouched = edit.inTime !== undefined || edit.outTime !== undefined;
  const worked = timesTouched ? spanMinutes(inTime, outTime) : row.workedMinutes;
  const working = edit.status === 'WEEKLY_OFF' || edit.status === 'HOLIDAY' ? false : row.working;
  const set = row.overtimeSet || edit.overtimeMinutes !== undefined;
  const overtime =
    edit.overtimeMinutes !== undefined
      ? edit.overtimeMinutes
      : row.overtimeSet || (!timesTouched && status === row.status)
        ? row.overtimeMinutes
        : overtimeFromHours({ status, working }, worked, standardMinutes);
  return {
    ...row,
    status,
    paid,
    lop,
    working,
    inTime,
    outTime,
    workedMinutes: worked,
    overtimeMinutes: overtime,
    overtimeSet: set,
    edited: true,
    note: edit.note !== undefined ? edit.note : row.note,
    original: row.original ?? { status: row.status, inTime: row.inTime, outTime: row.outTime, overtimeMinutes: row.overtimeMinutes },
  };
}

export interface DayTotals {
  paidDays: number;
  lopDays: number;
  overtimeMinutes: number;
  /** Paise, for the days that are paid as overtime. */
  overtimePay: number;
}

/** The totals the table shows while HR edits; payroll works the real ones out when it is saved. */
export function totalsOf(rows: readonly PayslipDayRowDto[], rule: { allowed: boolean; ratePerHour: number; multiplier: number }): DayTotals {
  const lop = rows.reduce((s, r) => s + r.lop, 0);
  const paidMinutes = rows.reduce((s, r) => s + (rule.allowed || r.overtimeSet ? r.overtimeMinutes : 0), 0);
  return {
    paidDays: rows.length - lop,
    lopDays: lop,
    overtimeMinutes: rows.reduce((s, r) => s + r.overtimeMinutes, 0),
    overtimePay: Math.round((paidMinutes / 60) * rule.ratePerHour * rule.multiplier),
  };
}

/** The whole list of hand edits to save: the ones already on the payslip plus what HR changed now. */
export function toOverrides(rows: readonly PayslipDayRowDto[], edits: DayEdits, standardMinutes: Counting): DayOverrideDto[] {
  const out: DayOverrideDto[] = [];
  for (const row of rows) {
    const edit = edits[row.date];
    if (edit === 'RESET' || (!row.edited && !edit)) continue;
    const cur = viewRow(row, edit, standardMinutes);
    const base = row.original ?? { status: row.status, inTime: row.inTime, outTime: row.outTime, overtimeMinutes: row.overtimeMinutes };
    const o: DayOverrideDto = { date: row.date };
    if (cur.status !== base.status && cur.status !== 'FUTURE') o.status = cur.status;
    if (cur.inTime !== base.inTime) o.inTime = cur.inTime;
    if (cur.outTime !== base.outTime) o.outTime = cur.outTime;
    if (cur.overtimeSet) o.overtimeMinutes = cur.overtimeMinutes;
    if (cur.note) o.note = cur.note;
    if (Object.keys(o).length > 1) out.push(o);
  }
  return out;
}
