import type { AttendanceDayDto } from '@vastu/contracts';
import { datesOfMonth, isWeeklyOff, parseWeeklyOff, type OffRule } from '@/shared/time/weeklyOff.js';
import { resolvePolicy, type PolicyVersion } from '../../engine/index.js';
import type { AttendanceRecord } from '../../domain/hr.entity.js';
import type { HrSettingsPort } from '../../domain/ports.js';

export interface Calendar {
  /** The weekly-off rule text in force on the "as of" date (shown and stored on salary rows). */
  text: string;
  /** A weekly off on this date (rules can change from a date). */
  isOff(date: string): boolean;
  /** The holiday on this date for this person, or null. */
  holiday(date: string): string | null;
  /** Not a working day: a weekly off or a holiday. */
  isNonWorking(date: string): boolean;
  /** The working dates of a `YYYY-MM` month. */
  workingDates(month: string): string[];
}

const SUNDAYS: OffRule[] = [{ weekday: 'SUN', weeks: [] }];
const parseCache = new Map<string, OffRule[]>();
function rulesOf(text: string): OffRule[] {
  let r = parseCache.get(text);
  if (!r) {
    const parsed = parseWeeklyOff(text);
    // A bad stored value (it cannot be, but) falls back to Sundays.
    r = parsed.ok ? parsed.rules : SUNDAYS;
    parseCache.set(text, r);
  }
  return r;
}

/** Who a calendar is for. Leave everything out for the company's own calendar. */
export interface CalendarSubject {
  id?: string;
  role?: string;
  designation?: string | null;
  employmentType?: string;
  /** Own legacy weekly-off rule (from the employee record). */
  weeklyOff?: string | null;
}

export interface Calendars {
  company: Calendar;
  of(person: CalendarSubject): Calendar;
}

/**
 * Loads everything once (weekly-off rules old and dated, holidays, work states) for working out many
 * people's calendars.
 *
 * Weekly offs resolve per date with the usual precedence (person > designation > role > employment
 * type > company). The older settings are the "always" layer underneath the dated changes made in
 * HR settings: the company setting, the per-role rules and a person's own rule.
 */
export async function loadCalendars(source: HrSettingsPort, asOf?: string): Promise<Calendars> {
  const [companyText, byRole, dated, holidays, states] = await Promise.all([
    source.weeklyOff(),
    source.roleWeeklyOff(),
    source.weeklyOffVersions(),
    source.holidays(),
    source.workStates(),
  ]);
  const ALWAYS = '0000-01-01';
  const legacy: PolicyVersion<string>[] = [
    { scope: { level: 'ORG', ref: null }, effectiveFrom: ALWAYS, payload: companyText },
    ...Object.entries(byRole)
      .filter((e): e is [string, string] => !!e[1])
      .map(([role, rule]) => ({ scope: { level: 'ROLE' as const, ref: role }, effectiveFrom: ALWAYS, payload: rule })),
  ];
  const versions = [...legacy, ...dated.map((v) => ({ ...v, payload: v.payload.rule }))];
  const today = asOf ?? new Date().toISOString().slice(0, 10);

  const build = (p: CalendarSubject): Calendar => {
    const own: PolicyVersion<string>[] =
      p.id && p.weeklyOff ? [{ scope: { level: 'EMPLOYEE', ref: p.id }, effectiveFrom: ALWAYS, payload: p.weeklyOff }] : [];
    const all = own.length ? [...own, ...versions] : versions;
    const who = { employeeId: p.id, role: p.role, designation: p.designation, employmentType: p.employmentType };
    const ruleOn = (date: string) => resolvePolicy(all, 'SUN', date, who).payload;
    const state = p.id ? states.get(p.id) : undefined;
    const holidayByDate = new Map<string, string>();
    for (const h of holidays)
      if (!h.optional && (h.states.length === 0 || (state !== undefined && h.states.includes(state)))) holidayByDate.set(h.date, h.name);
    const isOff = (date: string) => isWeeklyOff(date, rulesOf(ruleOn(date)));
    const holiday = (date: string) => holidayByDate.get(date) ?? null;
    return {
      text: ruleOn(today),
      isOff,
      holiday,
      isNonWorking: (date) => isOff(date) || holiday(date) !== null,
      workingDates: (month) => datesOfMonth(month).filter((d) => !isOff(d) && holiday(d) === null),
    };
  };
  return { company: build({}), of: build };
}

/** One calendar, for a single person. */
export async function loadCalendar(source: HrSettingsPort, person: CalendarSubject = {}, asOf?: string): Promise<Calendar> {
  return (await loadCalendars(source, asOf)).of(person);
}

/** One calendar day as the apps show it. `today` is the business "today". */
export function dayView(
  date: string,
  record: AttendanceRecord | undefined,
  calendar: Calendar,
  today: string,
): AttendanceDayDto {
  const holiday = calendar.holiday(date);
  const offDay = calendar.isOff(date) || holiday !== null;
  const status = record ? 'PRESENT' : date > today ? 'FUTURE' : offDay ? 'OFF' : 'ABSENT';
  return {
    date,
    status,
    offDay,
    holiday,
    inAt: record?.inAt.toISOString() ?? null,
    outAt: record?.outAt?.toISOString() ?? null,
    method: record?.method ?? null,
    inLocation: record?.inLocation ?? null,
    outLocation: record?.outLocation ?? null,
    missingOut: !!record && record.outAt === null && date < today,
    corrected: !!record?.correctedAt,
    note: record?.note ?? null,
  };
}

/**
 * The month's pay for one person:
 *  - salaried: salary × days present (never more than the working days) ÷ working days;
 *  - contractual, daily: rate × days present;
 *  - contractual, monthly: the fixed amount, whatever the attendance.
 */
export function computePayable(
  person: {
    employmentType?: string;
    payBasis?: string | null;
    fixedSalary: number;
    dailyRate?: number;
  },
  presentDays: number,
  workingDays: number,
): number {
  if (person.employmentType === 'CONTRACTUAL') {
    if (person.payBasis === 'MONTHLY') return Math.round(person.fixedSalary);
    return Math.round((person.dailyRate ?? 0) * presentDays);
  }
  if (workingDays <= 0) return 0;
  return Math.round((person.fixedSalary * Math.min(presentDays, workingDays)) / workingDays);
}

export const payBasisOf = (person: {
  employmentType?: string;
  payBasis?: string | null;
}): 'SALARIED' | 'DAILY' | 'MONTHLY' =>
  person.employmentType === 'CONTRACTUAL'
    ? person.payBasis === 'MONTHLY'
      ? 'MONTHLY'
      : 'DAILY'
    : 'SALARIED';
