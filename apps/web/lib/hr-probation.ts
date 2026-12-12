/** Where a person stands on probation, from the dates alone (no clock reads: pass today in). */
export type ProbationState = 'NONE' | 'ON' | 'SOON' | 'OVERDUE' | 'CONFIRMED';

export interface ProbationInfo {
  state: ProbationState;
  /** Whole days until the end (negative once past); null without an end date. */
  days: number | null;
}

export const SOON_DAYS = 30;

const DAY = 86_400_000;
const between = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

export function probationOf(p: { confirmedOn: string | null; probationEndsOn: string | null }, today: string): ProbationInfo {
  if (p.confirmedOn) return { state: 'CONFIRMED', days: null };
  if (!p.probationEndsOn) return { state: 'NONE', days: null };
  const days = between(today, p.probationEndsOn);
  return { state: days < 0 ? 'OVERDUE' : days <= SOON_DAYS ? 'SOON' : 'ON', days };
}

export const PROBATION_FILTERS = ['ALL', 'ON', 'SOON', 'OVERDUE'] as const;
export type ProbationFilter = (typeof PROBATION_FILTERS)[number];

/** Does a person pass the filter? ON = anyone on probation, SOON = ends within 30 days, OVERDUE = past its end and unconfirmed. */
export function matchesProbation(f: ProbationFilter, i: ProbationInfo): boolean {
  if (f === 'ALL') return true;
  if (f === 'ON') return i.state === 'ON' || i.state === 'SOON' || i.state === 'OVERDUE';
  if (f === 'SOON') return i.state === 'SOON';
  return i.state === 'OVERDUE';
}

/** `from` plus whole months, the day clamped to the month's length (31 Jan + 1 month = 28 Feb). */
export function addMonths(from: string, months: number): string {
  const [y, m, d] = from.split('-').map(Number) as [number, number, number];
  const t = y * 12 + (m - 1) + months;
  const year = Math.floor(t / 12);
  const month = (t % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
