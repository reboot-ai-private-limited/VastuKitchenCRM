import type { AttendanceDayDto } from '@vastu/contracts';
import { parseWeeklyOff, isWeeklyOff, type OffRule } from '@/shared/time/weeklyOff.js';
import type { AttendanceRecord } from '../../domain/hr.entity.js';
import type { HrSettingsPort } from '../../domain/ports.js';

export interface Calendar {
  /** The rule text in force (stored on salary rows). */
  text: string;
  rules: OffRule[];
}

const toCalendar = (text: string): Calendar => {
  const parsed = parseWeeklyOff(text);
  return parsed.ok
    ? { text, rules: parsed.rules }
    : { text: 'SUN', rules: [{ weekday: 'SUN', weeks: [] }] };
};

/** The company's weekly-off rule; a bad stored value (it cannot be, but) falls back to Sundays. */
export async function loadCalendar(settings: HrSettingsPort): Promise<Calendar> {
  return toCalendar(await settings.weeklyOff());
}

export interface Calendars {
  company: Calendar;
  /** One person's days off: their own rule, else their role's, else the company's. */
  of(person: { role: string; weeklyOff?: string | null }): Calendar;
}

/** Loads the company and role rules once, for working out many people's calendars. */
export async function loadCalendars(settings: HrSettingsPort): Promise<Calendars> {
  const [companyText, byRole] = await Promise.all([settings.weeklyOff(), settings.roleWeeklyOff()]);
  const company = toCalendar(companyText);
  const cache = new Map<string, Calendar>();
  return {
    company,
    of(person) {
      const text = person.weeklyOff || byRole[person.role] || null;
      if (!text) return company;
      let c = cache.get(text);
      if (!c) cache.set(text, (c = toCalendar(text)));
      return c;
    },
  };
}

/** One calendar day as the apps show it. `today` is the business "today". */
export function dayView(
  date: string,
  record: AttendanceRecord | undefined,
  calendar: Calendar,
  today: string,
): AttendanceDayDto {
  const offDay = isWeeklyOff(date, calendar.rules);
  const status = record ? 'PRESENT' : date > today ? 'FUTURE' : offDay ? 'OFF' : 'ABSENT';
  return {
    date,
    status,
    offDay,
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
