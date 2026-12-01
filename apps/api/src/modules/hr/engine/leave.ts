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
): LeaveEntry[] {
  if (type.accrual === 'NONE' || type.accrualDays <= 0 || joiningDate > today) return [];
  const out: LeaveEntry[] = [];
  if (type.accrual === 'MONTHLY') {
    for (let ym = joiningDate.slice(0, 7); `${ym}-01` <= today; ym = addMonth(ym)) {
      const key = `ACC:${ym}`;
      if (have.has(key)) continue;
      const first = ym === joiningDate.slice(0, 7);
      const [y, m] = ym.split('-').map(Number) as [number, number];
      const total = daysIn(y, m);
      const left = first ? total - Number(joiningDate.slice(8, 10)) + 1 : total;
      const days = first && type.proRataOnJoin ? toHalf((type.accrualDays * left) / total) : type.accrualDays;
      if (days > 0)
        out.push({ typeCode: type.code, date: first ? joiningDate : `${ym}-01`, kind: 'ACCRUAL', days, key, note: `Earned for ${ym}${first && days < type.accrualDays ? ' (joined mid-month)' : ''}` });
    }
    return out;
  }
  // YEARLY
  for (let year = leaveYearOf(joiningDate, yearStartMonth); year.start <= today; year = leaveYearOf(addDay(year.end), yearStartMonth)) {
    const key = `ACC:${year.label}`;
    if (have.has(key)) continue;
    const first = joiningDate >= year.start;
    let days = type.accrualDays;
    if (first && type.proRataOnJoin) {
      const monthsLeft = monthsBetween(joiningDate, year.end);
      days = toHalf((type.accrualDays * monthsLeft) / 12);
    }
    if (days > 0)
      out.push({ typeCode: type.code, date: first ? joiningDate : year.start, kind: 'ACCRUAL', days, key, note: `Earned for leave year ${year.label}` });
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
export function dueYearEnds(type: LeaveTypeRules, entries: readonly LeaveEntry[], today: string, yearStartMonth: number, have: ReadonlySet<string>): LeaveEntry[] {
  if (type.accrual === 'NONE' || type.carryForwardMax === null) return [];
  const mine = entries.filter((e) => e.typeCode === type.code);
  if (mine.length === 0) return [];
  const firstDate = mine.reduce((a, e) => (e.date < a ? e.date : a), mine[0]!.date);
  const out: LeaveEntry[] = [];
  const all = [...entries];
  for (let year = leaveYearOf(firstDate, yearStartMonth); year.end < today; year = leaveYearOf(addDay(year.end), yearStartMonth)) {
    const key = `YE:${year.label}`;
    if (have.has(key)) continue;
    const balance = balanceOf(all, type.code, year.end);
    const excess = toHalf(balance - type.carryForwardMax);
    if (excess > 0) {
      const e: LeaveEntry = {
        typeCode: type.code,
        date: year.end,
        kind: type.encashUnused ? 'ENCASH' : 'CARRY_LAPSE',
        days: -excess,
        key,
        note: `${type.encashUnused ? 'Paid out' : 'Lapsed'}: over the ${type.carryForwardMax}-day carry-forward at the end of ${year.label}`,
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
