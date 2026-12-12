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
  /** A day's leftover minutes up to this many are not counted (0 counts every minute). */
  graceMinutes: number;
  /** Overtime is counted in blocks of this many minutes (1 = by the minute). */
  stepMinutes: number;
}

export const DEFAULT_OVERTIME_POLICY: OvertimePolicy = {
  mode: 'OFF',
  standardMinutes: 480,
  ratePerHour: 100,
  graceMinutes: 0,
  stepMinutes: 1,
};

/** What `dayOvertime` needs from a rule; grace and step are missing on old rules (none). */
export type OvertimeCounting = Pick<OvertimePolicy, 'standardMinutes'> & Partial<Pick<OvertimePolicy, 'graceMinutes' | 'stepMinutes'>>;

/**
 * Overtime of the grace or less is nothing. Otherwise whole blocks count; what is left over counts
 * as one more block only when it is more than the grace. Block 60, grace 15: 1h15m is 1h, 1h16m is 2h, 10m is nothing.
 */
export function roundOvertime(minutes: number, graceMinutes = 0, stepMinutes = 1): number {
  if (minutes <= Math.max(0, graceMinutes)) return 0;
  const step = Math.max(1, Math.floor(stepMinutes));
  const whole = Math.floor(minutes / step) * step;
  return minutes - whole > Math.max(0, graceMinutes) ? whole + step : whole;
}

/**
 * The rule as stored on a payslip. Payslips worked out before the fixed rate carry one multiplier
 * or three (and caps and more); they are read, never rewritten.
 */
export interface StoredOvertimeRule {
  mode: 'OFF' | 'PAY';
  standardMinutes: number;
  graceMinutes?: number | undefined;
  stepMinutes?: number | undefined;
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
  /** Their own grace and block; missing means the company's. Only for a custom rule. */
  graceMinutes?: number | undefined;
  stepMinutes?: number | undefined;
}

/** The company rule with a person's own grace and block laid over it. */
export function countingFor(company: OvertimeCounting, person: PersonOvertime | null | undefined): OvertimeCounting {
  const own = person?.type === 'CUSTOM' ? person : null;
  return {
    standardMinutes: company.standardMinutes,
    graceMinutes: own?.graceMinutes ?? company.graceMinutes ?? 0,
    stepMinutes: own?.stepMinutes ?? company.stepMinutes ?? 1,
  };
}

/** The rupees an hour for one person: their own, the company's, or null when not paid for them. */
export function ratePerHourFor(company: Pick<OvertimePolicy, 'ratePerHour'>, person: PersonOvertime | null | undefined): number | null {
  const own = person?.type ?? 'COMPANY';
  if (own === 'NONE') return null;
  const rate = own === 'CUSTOM' ? person?.ratePerHour : company.ratePerHour;
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : (company.ratePerHour > 0 ? company.ratePerHour : DEFAULT_OVERTIME_POLICY.ratePerHour);
}

/**
 * Whether overtime is paid for a person, and at what rate (rupees an hour):
 * - their own setting "No overtime": never;
 * - their own setting "Custom": always, even when the company rule is off (how one person is allowed);
 * - otherwise the company rule.
 */
export function overtimeEligibility(company: Pick<OvertimePolicy, 'mode' | 'ratePerHour'>, person: PersonOvertime | null | undefined): { allowed: boolean; rate: number | null; why: 'COMPANY' | 'CUSTOM' | 'PERSON_OFF' | 'COMPANY_OFF' } {
  const own = person?.type ?? 'COMPANY';
  if (own === 'NONE') return { allowed: false, rate: null, why: 'PERSON_OFF' };
  if (own === 'CUSTOM') return { allowed: true, rate: ratePerHourFor(company, person), why: 'CUSTOM' };
  return company.mode === 'PAY' ? { allowed: true, rate: ratePerHourFor(company, person), why: 'COMPANY' } : { allowed: false, rate: null, why: 'COMPANY_OFF' };
}

export interface OvertimeDayInput {
  date: string;
  /** Minutes between check-in and check-out; null with no check-out. */
  workedMinutes: number | null;
  kind: OvertimeKind;
}

/** Overtime minutes of one day. */
export function dayOvertime(d: OvertimeDayInput, p: OvertimeCounting): number {
  if (d.workedMinutes === null || d.workedMinutes <= 0) return 0;
  const raw = d.kind === 'WORKING_DAY' ? Math.max(0, d.workedMinutes - p.standardMinutes) : d.workedMinutes;
  return roundOvertime(raw, p.graceMinutes, p.stepMinutes);
}

export type MinutesByKind = Record<OvertimeKind, number>;
export const NO_MINUTES: MinutesByKind = { WORKING_DAY: 0, WEEKLY_OFF: 0, HOLIDAY: 0 };
export const totalMinutes = (m: MinutesByKind): number => m.WORKING_DAY + m.WEEKLY_OFF + m.HOLIDAY;

/** The month's overtime from its days, by kind of day. */
export function summarizeOvertime(days: readonly OvertimeDayInput[], p: OvertimeCounting): { byKind: MinutesByKind } {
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

/** ", the first 15 minutes ignored, counted by the hour" — empty for a rule with neither. */
export function countWords(r: { graceMinutes?: number | undefined; stepMinutes?: number | undefined }): string {
  const g = r.graceMinutes ?? 0;
  const s = r.stepMinutes ?? 1;
  const step = s === 60 ? 'by the hour' : s > 1 ? `in ${s}-minute blocks` : '';
  return [g > 0 ? `the first ${g} minutes over are ignored` : '', step ? `counted ${step}` : ''].filter(Boolean).map((x) => `, ${x}`).join('');
}

/** "6h 30m", "45m", "2h". */
export function hoursText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ') || '0m';
}

// ---- paid now, carried, due ----

/** Overtime time and its money (paise), as carried or paid out. */
export interface OvertimeMoney {
  minutes: number;
  amount: number;
}
export const NO_MONEY: OvertimeMoney = { minutes: 0, amount: 0 };

/**
 * Holds back `carry` minutes of what would be paid this month (working-day overtime first, then
 * weekly off, then holidays); the rest is paid now.
 */
export function splitCarry(paid: MinutesByKind, carryMinutes: number): { paid: MinutesByKind; carried: MinutesByKind } {
  const left: MinutesByKind = { ...paid };
  const carried: MinutesByKind = { ...NO_MINUTES };
  let todo = Math.max(0, Math.min(Math.floor(carryMinutes), totalMinutes(paid)));
  for (const k of OVERTIME_KINDS) {
    const take = Math.min(todo, left[k]);
    left[k] -= take;
    carried[k] += take;
    todo -= take;
  }
  return { paid: left, carried };
}

/** What earlier months carried and have not paid out yet: carried less paid from dues. */
export function outstandingDue(earlier: ReadonlyArray<{ carry?: OvertimeMoney | undefined; duePaid?: OvertimeMoney | undefined }>): OvertimeMoney {
  const sum = (pick: (e: (typeof earlier)[number]) => OvertimeMoney | undefined) => earlier.reduce((n, e) => ({ minutes: n.minutes + (pick(e)?.minutes ?? 0), amount: n.amount + (pick(e)?.amount ?? 0) }), { ...NO_MONEY });
  const carried = sum((e) => e.carry);
  const paid = sum((e) => e.duePaid);
  return { minutes: Math.max(0, carried.minutes - paid.minutes), amount: Math.max(0, carried.amount - paid.amount) };
}

/** Pays `wantMinutes` of the outstanding dues at their average rate (all of it when it is the whole). */
export function payFromDue(outstanding: OvertimeMoney, wantMinutes: number): OvertimeMoney {
  const minutes = Math.max(0, Math.min(Math.floor(wantMinutes), outstanding.minutes));
  if (minutes === 0) return { ...NO_MONEY };
  return { minutes, amount: minutes === outstanding.minutes ? outstanding.amount : Math.round((outstanding.amount * minutes) / outstanding.minutes) };
}
