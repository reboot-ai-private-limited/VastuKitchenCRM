/**
 * Overtime from punches. Pure: minutes in, minutes and paise out.
 *
 * What counts: on a working day, the minutes worked beyond the standard day; on a weekly off or a
 * holiday, every minute worked. Days under the minimum are ignored and the rest are rounded down
 * to a step (e.g. 15 minutes). Whether it is PAID is the person's overtime rule (company,
 * designation or person); the minutes are worked out for everyone so HR can see what was worked.
 */

export type OvertimeKind = 'WORKING_DAY' | 'WEEKLY_OFF' | 'HOLIDAY';
export const OVERTIME_KINDS: readonly OvertimeKind[] = ['WORKING_DAY', 'WEEKLY_OFF', 'HOLIDAY'];

export interface OvertimePolicy {
  /** OFF: not paid (the default). */
  mode: 'OFF' | 'PAY';
  /** Minutes in a standard working day. */
  standardMinutes: number;
  /** A day with less overtime than this counts as none. */
  minMinutesToCount: number;
  /** Round each day down to this many minutes; 0 = no rounding. */
  roundTo: 0 | 5 | 10 | 15 | 30;
  /** Times the hourly rate, by kind of day. */
  multipliers: Record<OvertimeKind, number>;
  /** What the hourly rate comes from. */
  rateBase: 'GROSS' | 'WAGES' | 'FIXED';
  /** Days a month's pay is divided by. */
  divisorDays: 'WORKING' | 26 | 30;
  /** The hourly rate when rateBase is FIXED (rupees). */
  fixedPerHour: number;
  /** Most overtime in a day / a week (Monday–Sunday) / a month, in minutes; null = no limit. A breach warns, never blocks. */
  caps: { dayMinutes: number | null; weekMinutes: number | null; monthMinutes: number | null };
}

export const DEFAULT_OVERTIME_POLICY: OvertimePolicy = {
  mode: 'OFF',
  standardMinutes: 480,
  minMinutesToCount: 30,
  roundTo: 15,
  multipliers: { WORKING_DAY: 2, WEEKLY_OFF: 2, HOLIDAY: 2 },
  rateBase: 'GROSS',
  divisorDays: 'WORKING',
  fixedPerHour: 0,
  caps: { dayMinutes: null, weekMinutes: null, monthMinutes: null },
};

export interface OvertimeDayInput {
  date: string;
  /** Minutes between check-in and check-out; null with no check-out. */
  workedMinutes: number | null;
  kind: OvertimeKind;
}

/** Overtime minutes of one day. */
export function dayOvertime(d: OvertimeDayInput, p: OvertimePolicy): number {
  if (d.workedMinutes === null || d.workedMinutes <= 0) return 0;
  const raw = d.kind === 'WORKING_DAY' ? Math.max(0, d.workedMinutes - p.standardMinutes) : d.workedMinutes;
  if (raw < p.minMinutesToCount || raw <= 0) return 0;
  return p.roundTo > 0 ? Math.floor(raw / p.roundTo) * p.roundTo : raw;
}

export type MinutesByKind = Record<OvertimeKind, number>;
export const NO_MINUTES: MinutesByKind = { WORKING_DAY: 0, WEEKLY_OFF: 0, HOLIDAY: 0 };
export const totalMinutes = (m: MinutesByKind): number => m.WORKING_DAY + m.WEEKLY_OFF + m.HOLIDAY;

const weekStart = (date: string): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

export interface OvertimeSummary {
  byKind: MinutesByKind;
  /** Days over the daily cap. */
  overDay: string[];
  /** Weeks (their Monday) over the weekly cap. */
  overWeek: string[];
}

/** The month's overtime from its days, with the dates and weeks that breach a cap. */
export function summarizeOvertime(days: readonly OvertimeDayInput[], p: OvertimePolicy): OvertimeSummary {
  const byKind: MinutesByKind = { ...NO_MINUTES };
  const weeks = new Map<string, number>();
  const overDay: string[] = [];
  for (const d of days) {
    const m = dayOvertime(d, p);
    if (m === 0) continue;
    byKind[d.kind] += m;
    weeks.set(weekStart(d.date), (weeks.get(weekStart(d.date)) ?? 0) + m);
    if (p.caps.dayMinutes !== null && m > p.caps.dayMinutes) overDay.push(d.date);
  }
  const overWeek = p.caps.weekMinutes === null ? [] : [...weeks].filter(([, m]) => m > p.caps.weekMinutes!).map(([w]) => w);
  return { byKind, overDay, overWeek };
}

/** Rupees an hour of overtime is based on, before the multiplier. */
export function hourlyRate(p: OvertimePolicy, monthlyBase: number, workingDays: number): number {
  if (p.rateBase === 'FIXED') return p.fixedPerHour;
  const divisor = p.divisorDays === 'WORKING' ? (workingDays > 0 ? workingDays : 26) : p.divisorDays;
  return monthlyBase / divisor / (p.standardMinutes / 60);
}

/** Paise for overtime minutes at an hourly rate (rupees): each kind at its own multiplier. */
export function overtimePay(minutes: MinutesByKind, ratePerHour: number, p: OvertimePolicy): number {
  return Math.round(OVERTIME_KINDS.reduce((s, k) => s + (minutes[k] / 60) * ratePerHour * p.multipliers[k], 0) * 100);
}

/** "6h 30m", "45m", "2h". */
export function hoursText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ') || '0m';
}

/** Which caps a total breaches. */
export function monthCapBreached(total: number, p: OvertimePolicy): boolean {
  return p.caps.monthMinutes !== null && total > p.caps.monthMinutes;
}
