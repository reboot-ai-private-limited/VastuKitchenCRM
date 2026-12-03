/**
 * Leave: how much of each leave type a person earns and when, what a request costs, and what
 * happens at the end of a leave year. Balances are never a stored number: they are the sum of
 * ledger entries (credits, uses, carry-over, lapses, adjustments), so every change can be traced.
 *
 * Credits are written ONCE per period with a key (`ACC:2026-11`, `YE:2026`), so working them out
 * again is harmless and a rule change affects only periods not yet credited.
 */

export interface LeaveTypeRules {
  code: string;
  paid: boolean;
  /** NONE = no balance kept (e.g. leave without pay: unlimited, always loss of pay). */
  accrual: 'MONTHLY' | 'YEARLY' | 'NONE';
  /** Days credited each period (each month, or each leave year). */
  accrualDays: number;
  /** Credit only part of the first period when someone joins during it. */
  proRataOnJoin: boolean;
  /** Days that carry into the next leave year; null = all of them; 0 = none (everything lapses). */
  carryForwardMax: number | null;
  /** What does not carry over is paid out (encashed) instead of lapsing. */
  encashUnused: boolean;
}

/**
 * What a leave type gives one person on one date: the type's own numbers with an entitlement rule
 * (for their designation, or them) laid over it. Rules are dated, so a change applies to credits
 * made from its date on; credits already written stay.
 */
export interface EntitlementOverride {
  typeCode: string;
  /** false: this person does not get this leave type at all. */
  eligible?: boolean | undefined;
  accrualDays?: number | undefined;
  /** null = everything carries over; a number caps it; missing = the type's own. */
  carryForwardMax?: number | null | undefined;
  usableOnProbation?: boolean | undefined;
  /** Extra days once service reaches a number of years (the highest reached applies, not the sum). */
  tenureBonus?: Array<{ afterYears: number; extraDays: number }> | undefined;
}

export interface EntitlementPayload {
  overrides: EntitlementOverride[];
}

export interface EffectiveLeaveRules {
  eligible: boolean;
  accrualDays: number;
  carryForwardMax: number | null;
  usableOnProbation: boolean;
}

/** Whole years of service on `date` (0 before the first anniversary). */
export function serviceYears(joinedOn: string, date: string): number {
  const [jy, jm, jd] = joinedOn.split('-').map(Number) as [number, number, number];
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  let years = y - jy;
  if (m < jm || (m === jm && d < jd)) years--;
  return Math.max(0, years);
}

export function effectiveRules(type: LeaveTypeRules & { usableOnProbation?: boolean }, o: EntitlementOverride | undefined, joinedOn: string | null, date: string): EffectiveLeaveRules {
  const years = joinedOn ? serviceYears(joinedOn, date) : 0;
  const bonus = (o?.tenureBonus ?? []).filter((s) => years >= s.afterYears).reduce((m, s) => Math.max(m, s.extraDays), 0);
  return {
    eligible: o?.eligible ?? true,
    accrualDays: (o?.accrualDays ?? type.accrualDays) + bonus,
    carryForwardMax: o && o.carryForwardMax !== undefined ? o.carryForwardMax : type.carryForwardMax,
    usableOnProbation: o?.usableOnProbation ?? type.usableOnProbation ?? true,
  };
}

/** The numbers in force on a date; the default is the leave type's own. */
export type RulesOn = (date: string) => Pick<EffectiveLeaveRules, 'accrualDays' | 'carryForwardMax'>;

export type LedgerKind = 'ACCRUAL' | 'USE' | 'CANCEL_USE' | 'CARRY_LAPSE' | 'ENCASH' | 'ADJUST';

export interface LeaveEntry {
  typeCode: string;
  /** `YYYY-MM-DD` the entry counts from. */
  date: string;
  kind: LedgerKind;
  /** + adds to the balance, − takes from it. */
  days: number;
  /** Idempotency key for credits and year ends; null for uses and adjustments. */
  key: string | null;
  note: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** Rounds to the nearest half day, never up past what was earned. */
export const toHalf = (d: number): number => Math.floor(d * 2 + 1e-9) / 2;

/** The leave year containing `date`: [start, end] given the month it starts in (1 = Jan, 4 = Apr). */
export function leaveYearOf(date: string, startMonth: number): { label: string; start: string; end: string } {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const startYear = m >= startMonth ? y : y - 1;
  const start = `${startYear}-${pad(startMonth)}-01`;
  const endY = startMonth === 1 ? startYear : startYear + 1;
  const endM = startMonth === 1 ? 12 : startMonth - 1;
  const end = `${endY}-${pad(endM)}-${pad(daysIn(endY, endM))}`;
  return { label: startMonth === 1 ? String(startYear) : `${startYear}-${String(startYear + 1).slice(2)}`, start, end };
}

const addMonth = (ym: string): string => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
};

/**
 * The credits due from the joining date up to `today` that are not in `have` yet.
 * Monthly: credited on the 1st (the joining date in the first month), pro-rata by days left.
 * Yearly: the year's days on the leave year's first day, pro-rata by whole months left when joining.
 */
export function dueAccruals(
  type: LeaveTypeRules,
  joiningDate: string,
  today: string,
  yearStartMonth: number,
  have: ReadonlySet<string>,
  rulesOn: RulesOn = () => ({ accrualDays: type.accrualDays, carryForwardMax: type.carryForwardMax }),
): LeaveEntry[] {
  if (type.accrual === 'NONE' || joiningDate > today) return [];
  const out: LeaveEntry[] = [];
  if (type.accrual === 'MONTHLY') {
    for (let ym = joiningDate.slice(0, 7); `${ym}-01` <= today; ym = addMonth(ym)) {
      const key = `ACC:${ym}`;
      if (have.has(key)) continue;
      const first = ym === joiningDate.slice(0, 7);
      const [y, m] = ym.split('-').map(Number) as [number, number];
      const total = daysIn(y, m);
      const left = first ? total - Number(joiningDate.slice(8, 10)) + 1 : total;
      const date = first ? joiningDate : `${ym}-01`;
      const perMonth = rulesOn(date).accrualDays;
      const days = first && type.proRataOnJoin ? toHalf((perMonth * left) / total) : perMonth;
      if (days > 0)
        out.push({ typeCode: type.code, date, kind: 'ACCRUAL', days, key, note: `Earned for ${ym}${first && days < perMonth ? ' (joined mid-month)' : ''}` });
    }
    return out;
  }
  // YEARLY
  for (let year = leaveYearOf(joiningDate, yearStartMonth); year.start <= today; year = leaveYearOf(addDay(year.end), yearStartMonth)) {
    const key = `ACC:${year.label}`;
    if (have.has(key)) continue;
    const first = joiningDate >= year.start;
    const date = first ? joiningDate : year.start;
    const perYear = rulesOn(date).accrualDays;
    let days = perYear;
    if (first && type.proRataOnJoin) {
      const monthsLeft = monthsBetween(joiningDate, year.end);
      days = toHalf((perYear * monthsLeft) / 12);
    }
    if (days > 0) out.push({ typeCode: type.code, date, kind: 'ACCRUAL', days, key, note: `Earned for leave year ${year.label}` });
  }
  return out;
}

function addDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Whole months from `from`'s month (counted if joined on or before the 15th) to `to`'s month. */
function monthsBetween(from: string, to: string): number {
  const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
  return months + (Number(from.slice(8, 10)) <= 15 ? 1 : 0);
}

/** The balance from entries on or before `asOf`. */
export function balanceOf(entries: readonly LeaveEntry[], typeCode: string, asOf: string): number {
  return entries.filter((e) => e.typeCode === typeCode && e.date <= asOf).reduce((s, e) => s + e.days, 0);
}

/**
 * Year ends between the first entry and `today` not handled yet: what exceeds the carry-forward
 * limit lapses (or is encashed), dated the last day of that leave year.
 */
export function dueYearEnds(
  type: LeaveTypeRules,
  entries: readonly LeaveEntry[],
  today: string,
  yearStartMonth: number,
  have: ReadonlySet<string>,
  rulesOn: RulesOn = () => ({ accrualDays: type.accrualDays, carryForwardMax: type.carryForwardMax }),
): LeaveEntry[] {
  if (type.accrual === 'NONE') return [];
  const mine = entries.filter((e) => e.typeCode === type.code);
  if (mine.length === 0) return [];
  const firstDate = mine.reduce((a, e) => (e.date < a ? e.date : a), mine[0]!.date);
  const out: LeaveEntry[] = [];
  const all = [...entries];
  for (let year = leaveYearOf(firstDate, yearStartMonth); year.end < today; year = leaveYearOf(addDay(year.end), yearStartMonth)) {
    const key = `YE:${year.label}`;
    if (have.has(key)) continue;
    const carry = rulesOn(year.end).carryForwardMax;
    if (carry === null) continue; // everything carries over
    const balance = balanceOf(all, type.code, year.end);
    const excess = toHalf(balance - carry);
    if (excess > 0) {
      const e: LeaveEntry = {
        typeCode: type.code,
        date: year.end,
        kind: type.encashUnused ? 'ENCASH' : 'CARRY_LAPSE',
        days: -excess,
        key,
        note: `${type.encashUnused ? 'Paid out' : 'Lapsed'}: over the ${carry}-day carry-forward at the end of ${year.label}`,
      };
      out.push(e);
      all.push(e);
    } else {
      // Record that the year end was handled even when nothing lapsed, so it is not re-checked.
      const e: LeaveEntry = { typeCode: type.code, date: year.end, kind: 'CARRY_LAPSE', days: 0, key, note: `Carried over in full from ${year.label}` };
      out.push(e);
      all.push(e);
    }
  }
  return out;
}

/**
 * Days a request costs. Weekly offs and holidays inside the range are free unless the type counts
 * them ("sandwich"); a half day is only for a single day.
 */
export function leaveDays(from: string, to: string, halfDay: boolean, isNonWorking: (date: string) => boolean, countOffDays: boolean): { days: number; dates: string[] } {
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDay(d)) if (countOffDays || !isNonWorking(d)) dates.push(d);
  if (halfDay) return { days: dates.length ? 0.5 : 0, dates };
  return { days: dates.length, dates };
}
