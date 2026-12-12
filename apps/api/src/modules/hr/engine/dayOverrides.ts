/**
 * HR's hand edits of a person's days in a draft payroll, applied over the attendance ledger before
 * loss of pay and overtime are worked out. Pure: days and edits in, days out.
 */
import { dayOvertime, type OvertimeCounting, type OvertimeKind } from './overtime.js';
import type { LedgerDay, LedgerStatus } from './attendance.js';

export type OverrideStatus = Exclude<LedgerStatus, 'FUTURE'>;

export interface DayOverride {
  date: string;
  status?: OverrideStatus | undefined;
  /** `null` = no check-in. */
  inTime?: string | null | undefined;
  /** `null` = no check-out. */
  outTime?: string | null | undefined;
  /** Overtime minutes for the day; paid whatever the company rule says. */
  overtimeMinutes?: number | undefined;
  /** On a leave day: not paid (loss of pay). */
  unpaid?: boolean | undefined;
  note?: string | null | undefined;
}

/** A day as payroll counts it: the ledger day with HR's edits over it. */
export interface PayDay extends LedgerDay {
  /** Overtime minutes: HR's figure, else what the day's hours give. */
  overtimeMinutes: number;
  /** Overtime minutes the day's hours give, whatever HR set. */
  hoursOvertime: number;
  /** What the hours give before the grace and the block (so the grace can be shown). */
  rawOvertime: number;
  /** HR set the overtime of this day by hand (so it is paid even when the company rule is off). */
  otSet: boolean;
  /** Which kind of day the overtime is on. */
  kind: OvertimeKind;
  edited: boolean;
  note: string | null;
  /** What the attendance records said, on an edited day. */
  original: { status: LedgerStatus; inTime: string | null; outTime: string | null; overtimeMinutes: number } | null;
}

/** Minutes since midnight of an `HH:MM` text. */
export const clockMinutes = (text: string): number => {
  const [h, m] = text.split(':').map(Number) as [number, number];
  return h * 60 + m;
};

/** Minutes from check-in to check-out; a check-out earlier than the check-in is the next morning. */
const span = (inTime: string, outTime: string): number => {
  const a = clockMinutes(inTime);
  const b = clockMinutes(outTime);
  return b >= a ? b - a : b + 1440 - a;
};

const PAID_SHARE: Record<OverrideStatus, [paid: number, lop: number]> = {
  PRESENT: [1, 0],
  HALF_DAY: [0.5, 0.5],
  ABSENT: [0, 1],
  WEEKLY_OFF: [1, 0],
  HOLIDAY: [1, 0],
  LEAVE: [1, 0],
};

/** No overtime on a day nobody was there. */
const countsOvertime = (s: LedgerStatus): boolean => s !== 'ABSENT' && s !== 'FUTURE';

const kindOf = (working: boolean, holiday: string | null, status: LedgerStatus): OvertimeKind =>
  working ? 'WORKING_DAY' : holiday !== null || status === 'HOLIDAY' ? 'HOLIDAY' : 'WEEKLY_OFF';

const isPayDay = (d: LedgerDay | PayDay): d is PayDay => 'otSet' in d;

/**
 * Days with edits over them. A day that already carries an edit (a `PayDay` from the attendance
 * adjustments) keeps it unless this pass edits that day again.
 */
export function applyDayOverrides(days: ReadonlyArray<LedgerDay | PayDay>, overrides: readonly DayOverride[], policy: OvertimeCounting): PayDay[] {
  const byDate = new Map(overrides.map((o) => [o.date, o]));
  const raw = { standardMinutes: policy.standardMinutes, graceMinutes: 0, stepMinutes: 1 };
  return days.map((d): PayDay => {
    const kind = kindOf(d.working, d.holiday, d.status);
    const computed = countsOvertime(d.status) ? dayOvertime({ date: d.date, workedMinutes: d.workedMinutes, kind }, policy) : 0;
    const rawNow = countsOvertime(d.status) ? dayOvertime({ date: d.date, workedMinutes: d.workedMinutes, kind }, raw) : 0;
    const o = byDate.get(d.date);
    const before = isPayDay(d) ? d : null;
    if (!o) {
      if (before) return { ...before, rawOvertime: rawNow };
      return { ...d, kind, overtimeMinutes: computed, hoursOvertime: computed, rawOvertime: rawNow, otSet: false, edited: false, note: null, original: null };
    }

    const status: LedgerStatus = o.status ?? d.status;
    const statusChanged = status !== d.status;
    const inTime = o.inTime !== undefined ? o.inTime : d.inTime;
    const outTime = o.outTime !== undefined ? o.outTime : d.outTime;
    const timesEdited = o.inTime !== undefined || o.outTime !== undefined;
    const worked = timesEdited ? (inTime && outTime ? span(inTime, outTime) : null) : d.workedMinutes;
    const working = o.status === 'WEEKLY_OFF' || o.status === 'HOLIDAY' ? false : d.working;
    const holiday = o.status === 'HOLIDAY' ? (d.holiday ?? 'Holiday') : d.holiday;
    const share = status === 'LEAVE' && o.unpaid ? ([0, 1] as [number, number]) : status !== 'FUTURE' ? PAID_SHARE[status] : ([d.paid, d.lop] as [number, number]);
    const [paid, lop] = (statusChanged || (status === 'LEAVE' && o.unpaid !== undefined)) && status !== 'FUTURE' ? share : [d.paid, d.lop];
    const k = kindOf(working, holiday, status);
    const fromHours = countsOvertime(status) ? dayOvertime({ date: d.date, workedMinutes: worked, kind: k }, policy) : 0;
    const note = o.note?.trim() || null;
    return {
      ...d,
      status,
      paid,
      lop,
      working,
      holiday,
      inTime,
      outTime,
      workedMinutes: worked,
      onOffDay: !working && (status === 'PRESENT' || status === 'HALF_DAY' || (worked ?? 0) > 0),
      leaveType: status === 'LEAVE' ? (o.unpaid ? 'Unpaid leave' : (statusChanged ? 'Leave' : d.leaveType) ?? 'Leave') : statusChanged ? null : d.leaveType,
      reason: `Set by hand${note ? `: ${note}` : ''}`,
      kind: k,
      overtimeMinutes: o.overtimeMinutes ?? (before?.otSet ? before.overtimeMinutes : fromHours),
      hoursOvertime: fromHours,
      rawOvertime: countsOvertime(status) ? dayOvertime({ date: d.date, workedMinutes: worked, kind: k }, raw) : 0,
      otSet: o.overtimeMinutes !== undefined || !!before?.otSet,
      edited: true,
      note,
      original: before?.original ?? { status: d.status, inTime: d.inTime, outTime: d.outTime, overtimeMinutes: computed },
    };
  });
}
