import type { HrPolicyPayload, HrPolicyType, HrScopeLevel } from '@vastu/contracts';

const COMPANY_ONLY: HrScopeLevel[] = ['ORG'];
const ANYONE: HrScopeLevel[] = ['ORG', 'EMPLOYMENT_TYPE', 'ROLE', 'DESIGNATION', 'EMPLOYEE'];
import { parseWeeklyOff } from '@/shared/time/weeklyOff.js';
import { checkPtSlabs, DEFAULT_ATTENDANCE_RULES, DEFAULT_OVERTIME_POLICY, INCOME_TAX_DEFAULTS, INDIA_STATUTORY_DEFAULTS } from '../engine/index.js';

/**
 * Every HR policy type: its words, its default and its extra rules beyond the Zod shape.
 * Adding a type = a schema in contracts (`HR_POLICY_PAYLOAD_SCHEMAS`) and an entry here; the
 * HR Settings API and screen pick it up.
 */
export interface HrPolicyDefinition<T extends HrPolicyType> {
  /** Who a version may be aimed at. Legal, company-wide values allow only ORG. */
  scopes: HrScopeLevel[];
  label: string;
  description: string;
  highImpact: boolean;
  default: HrPolicyPayload<T>;
  /** What is wrong with a payload that passed its schema, or null. */
  check?: (payload: HrPolicyPayload<T>) => string | null;
}

export type HrPolicyRegistry = { [T in HrPolicyType]: HrPolicyDefinition<T> };

export const HR_POLICIES: HrPolicyRegistry = {
  'statutory.in': {
    scopes: COMPANY_ONLY,
    label: 'Statutory values (India)',
    description:
      'EPF and ESI rates and wage ceilings, professional tax slabs by state, and the Code on Wages share. Salaries already set keep their figures until their CTC is re-applied.',
    highImpact: true,
    default: INDIA_STATUTORY_DEFAULTS as HrPolicyPayload<'statutory.in'>,
    check: (p) => {
      if (p.epf.epsRate > p.epf.employerRate) return 'The EPS share cannot be more than the employer EPF rate';
      if (!p.pt['DEFAULT']) return 'Keep a DEFAULT professional tax rule (it can have no slabs)';
      for (const [state, rule] of Object.entries(p.pt)) {
        const wrong = checkPtSlabs(rule.slabs);
        if (wrong) return `Professional tax (${state}): ${wrong}`;
      }
      return null;
    },
  },
  probation: {
    scopes: ANYONE,
    label: 'Probation and notice',
    description:
      'How long probation lasts from the joining date, and the notice period on probation and after confirmation. A person can have their own probation end date.',
    highImpact: false,
    default: { months: 6, noticeDaysOnProbation: 15, noticeDaysConfirmed: 30 },
  },
  payCycle: {
    scopes: ANYONE,
    label: 'Pay cycle',
    description:
      'What a day of pay is worked out from when a month is prorated (joiners, leavers, unpaid days), and the day salaries are paid.',
    highImpact: true,
    // Working days matches how the salary sheet has always prorated.
    default: { prorationBasis: 'WORKING_DAYS', payDay: 7 },
  },
  weeklyOff: {
    scopes: ANYONE,
    label: 'Weekly days off',
    description:
      'The weekly days off, such as every Sunday and the 1st and 3rd Saturday — not counted inside a leave. Each set of rules starts on a date and holds until the next set starts. Roles and people with their own weekly off keep it.',
    highImpact: true,
    // The real "always" value is the company weekly-off setting; see HrPolicyBaselines.
    default: { rule: 'SUN' },
    check: (p) => {
      const parsed = parseWeeklyOff(p.rule);
      return parsed.ok ? null : parsed.problem;
    },
  },
  attendance: {
    scopes: ANYONE,
    label: 'Attendance rules',
    description:
      'When a day counts as full, half or absent, the start time and grace for late marks, and what a missed check-out counts as. The defaults keep it simple: any check-in is a full day.',
    highImpact: true,
    default: DEFAULT_ATTENDANCE_RULES,
    check: (p) =>
      p.fullDayHours > 0 && p.halfDayHours > p.fullDayHours ? 'Hours for a half day cannot be more than for a full day' : null,
  },
  incomeTax: {
    scopes: COMPANY_ONLY,
    label: 'Income tax (TDS on salary)',
    description:
      'New-regime slabs, standard deduction, the rebate limit and cess. Each month payroll takes the year’s projected tax, less what was already taken, spread over the months left in the financial year. Salaried staff only.',
    highImpact: true,
    default: { enabled: true, ...INCOME_TAX_DEFAULTS },
    check: (p) => {
      if (p.slabs[0]?.from !== 0) return 'The first slab starts at ₹0';
      for (let i = 1; i < p.slabs.length; i++) if (p.slabs[i]!.from <= p.slabs[i - 1]!.from) return 'Each slab starts above the one before';
      return null;
    },
  },
  overtime: {
    scopes: ANYONE,
    label: 'Overtime',
    description:
      'Whether overtime is paid, and at what rate: hours beyond the standard day on a working day, and all hours on a weekly off or holiday, taken from check-in and check-out. Off for everyone until you turn it on for a designation or person. HR can still add overtime for anyone in the draft payroll; for someone it is off for, that needs a reason and shows a warning. Check your state’s rules (the Factories Act asks for double the ordinary rate).',
    highImpact: true,
    default: DEFAULT_OVERTIME_POLICY,
    check: (p) => {
      if (p.rateBase === 'FIXED' && !(p.fixedPerHour > 0)) return 'Give the fixed rate an hour, or pick another base';
      if (p.mode === 'PAY' && Object.values(p.multipliers).every((m) => m === 0)) return 'Every multiplier is 0, so nothing would be paid';
      return null;
    },
  },
  leaveEntitlement: {
    scopes: ANYONE,
    label: 'Leave entitlement by designation or person',
    description:
      'Change what a leave type gives: days a year or month, how much carries over, whether it is for them at all, usable on probation, and extra days with years of service. A rule for a designation or person replaces the company’s entitlement rule for them, so it starts as a copy; list every leave type that should differ. Changes apply to leave earned from their date on.',
    highImpact: true,
    default: { overrides: [] },
    check: (p) => {
      const seen = new Set<string>();
      for (const o of p.overrides) {
        if (seen.has(o.typeCode)) return `${o.typeCode} is listed twice`;
        seen.add(o.typeCode);
        const years = (o.tenureBonus ?? []).map((t) => t.afterYears);
        if (years.some((y, i) => i > 0 && y <= years[i - 1]!)) return `${o.typeCode}: the years of service must go up each row`;
      }
      return null;
    },
  },
  leaveYear: {
    scopes: COMPANY_ONLY,
    label: 'Leave year',
    description:
      'When the leave year starts: yearly leave is credited on its first day, and what does not carry over lapses (or is paid out) on its last.',
    highImpact: false,
    default: { startMonth: 1 },
  },
};

/** Where a type's "always" value lives outside HR settings (older settings), when it does. */
export type HrPolicyBaselines = Partial<{ [T in HrPolicyType]: () => Promise<HrPolicyPayload<T>> }>;
