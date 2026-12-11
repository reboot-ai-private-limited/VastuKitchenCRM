/**
 * Overtime from punches. Pure: minutes in, minutes and paise out.
 *
 * One company rule: on a working day the minutes worked beyond the standard day count, on a weekly
 * off or a holiday every minute worked counts, and every overtime hour is paid a fixed rupee amount
 * (the company's, or the person's own). The minutes are worked out for everyone so HR can see what
 * was worked; whether they are paid is the rule's on/off and the person's own setting.
 */

export type OvertimeKind = 'WORKING_DAY' | 'WEEKLY_OFF' | 'HOLIDAY';
export const OVERTIME_KINDS: readonly OvertimeKind[] = ['WORKING_DAY', 'WEEKLY_OFF', 'HOLIDAY'];

export interface OvertimePolicy {
  /** OFF: not paid (the default). */
  mode: 'OFF' | 'PAY';
  /** Minutes in a standard working day. */
  standardMinutes: number;
  /** Whole rupees for each overtime hour. */
  ratePerHour: number;
}

export const DEFAULT_OVERTIME_POLICY: OvertimePolicy = {
  mode: 'OFF',
  standardMinutes: 480,
  ratePerHour: 100,
};

/**
 * The rule as stored on a payslip. Payslips worked out before the fixed rate carry one multiplier
 * or three (and caps and more); they are read, never rewritten.
 */
export interface StoredOvertimeRule {
  mode: 'OFF' | 'PAY';
  standardMinutes: number;
  ratePerHour?: number | undefined;
  multiplier?: number | undefined;
  multipliers?: Record<OvertimeKind, number> | undefined;
}

/** The multipliers of an old stored rule; null for a fixed-rate one. */
export function multipliersOf(rule: StoredOvertimeRule): Record<OvertimeKind, number> | null {
  if (rule.multipliers) return rule.multipliers;
  if (rule.multiplier !== undefined) return { WORKING_DAY: rule.multiplier, WEEKLY_OFF: rule.multiplier, HOLIDAY: rule.multiplier };
  return null;
}

/** How one person's overtime is paid, from their profile. */
export interface PersonOvertime {
  type: 'COMPANY' | 'CUSTOM' | 'NONE';
  ratePerHour?: number | undefined;
}

/** The rupees an hour for one person: their own, the company's, or null when not paid for them. */
export function ratePerHourFor(company: Pick<OvertimePolicy, 'ratePerHour'>, person: PersonOvertime | null | undefined): number | null {
  const own = person?.type ?? 'COMPANY';
  if (own === 'NONE') return null;
  const rate = own === 'CUSTOM' ? person?.ratePerHour : company.ratePerHour;
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : (company.ratePerHour > 0 ? company.ratePerHour : DEFAULT_OVERTIME_POLICY.ratePerHour);
}

export interface OvertimeDayInput {
  date: string;
  /** Minutes between check-in and check-out; null with no check-out. */
  workedMinutes: number | null;
  kind: OvertimeKind;
}

/** Overtime minutes of one day. */
export function dayOvertime(d: OvertimeDayInput, p: Pick<OvertimePolicy, 'standardMinutes'>): number {
  if (d.workedMinutes === null || d.workedMinutes <= 0) return 0;
  return d.kind === 'WORKING_DAY' ? Math.max(0, d.workedMinutes - p.standardMinutes) : d.workedMinutes;
}

export type MinutesByKind = Record<OvertimeKind, number>;
export const NO_MINUTES: MinutesByKind = { WORKING_DAY: 0, WEEKLY_OFF: 0, HOLIDAY: 0 };
export const totalMinutes = (m: MinutesByKind): number => m.WORKING_DAY + m.WEEKLY_OFF + m.HOLIDAY;

/** The month's overtime from its days, by kind of day. */
export function summarizeOvertime(days: readonly OvertimeDayInput[], p: Pick<OvertimePolicy, 'standardMinutes'>): { byKind: MinutesByKind } {
  const byKind: MinutesByKind = { ...NO_MINUTES };
  for (const d of days) byKind[d.kind] += dayOvertime(d, p);
  return { byKind };
}

/**
 * Paise for overtime minutes: every hour at the fixed rate (rupees an hour). A payslip worked out
 * before the fixed rate gives its hourly pay (rupees) and its multipliers, which are still used.
 */
export function overtimePay(minutes: MinutesByKind, ratePerHour: number, multipliers?: Record<OvertimeKind, number> | null): number {
  return Math.round(OVERTIME_KINDS.reduce((s, k) => s + (minutes[k] / 60) * ratePerHour * (multipliers?.[k] ?? 1), 0) * 100);
}

/** "6h 30m", "45m", "2h". */
export function hoursText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ') || '0m';
}
