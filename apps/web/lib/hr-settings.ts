import type {
  HrPolicyType,
  IncomeTaxPolicyDto,
  AttendancePolicyDto,
  OvertimePolicyDto,
  WeeklyOffPolicyDto,
  HrPolicyDto,
  HrPolicyVersionDto,
  IndiaStatutoryDto,
  PayCyclePolicyDto,
  ProbationPolicyDto,
} from '@vastu/contracts';
import { formatINR } from './format';
import { describeWeeklyOff } from './hr';
import { roundOvertime } from './hr-day-table';

/** Pure helpers for the HR Settings screen (tested in hr-settings.test.ts). */

const pct = (rate: number): string => `${+(rate * 100).toFixed(4)}%`;

export const PRORATION_LABEL: Record<PayCyclePolicyDto['prorationBasis'], string> = {
  CALENDAR_DAYS: 'Days in the month',
  WORKING_DAYS: 'Working days (without weekly offs)',
  FIXED_30: 'Always 30 days',
  FIXED_26: 'Always 26 days',
};

const ordinal = (n: number): string => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

export function describePtSlabs(slabs: IndiaStatutoryDto['pt'][string]['slabs']): string {
  if (slabs.length === 0) return 'none';
  return slabs
    .map(
      (s) =>
        `${formatINR(s.from)}${s.to === null ? ' and above' : `–${formatINR(s.to)}`}: ${formatINR(s.amount)}`,
    )
    .join(' · ');
}

/** One line in plain words for any policy payload. */
/** The graces HR can pick for overtime: minutes at the end that are not counted. */
export const OVERTIME_GRACES = [0, 10, 15, 20, 30] as const;
/** The blocks overtime can be counted in. */
export const OVERTIME_STEPS = [
  { value: 1, label: 'By the minute' },
  { value: 15, label: 'In 15-minute blocks' },
  { value: 30, label: 'In half hours' },
  { value: 60, label: 'By the hour' },
] as const;

/** ", the first 15 minutes over are ignored, counted by the hour" — empty with neither. */
export function overtimeCountWords(p: { graceMinutes?: number | undefined; stepMinutes?: number | undefined }): string {
  const g = p.graceMinutes ?? 0;
  const s = p.stepMinutes ?? 1;
  const step = s === 60 ? 'counted by the hour' : s === 30 ? 'counted in half hours' : s > 1 ? `counted in ${s}-minute blocks` : '';
  return [g > 0 ? `the first ${g} minutes over are ignored` : '', step].filter(Boolean).map((x) => `, ${x}`).join('');
}

/** A worked example for the settings screen: what 1h 15m and 1h 16m over would pay. */
export function overtimeExample(p: { graceMinutes?: number | undefined; stepMinutes?: number | undefined }): string {
  const g = p.graceMinutes ?? 0;
  const s = p.stepMinutes ?? 1;
  if (g === 0 && s === 1) return 'Every minute over the standard day is paid.';
  const t = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
  const sample = [g, 60 + g, 61 + g].filter((m, i, a) => m > 0 && a.indexOf(m) === i);
  return `Example: ${sample.map((m) => `${t(m)} over counts as ${roundOvertime(m, g, s) === 0 ? 'nothing' : t(roundOvertime(m, g, s))}`).join('; ')}.`;
}

export function describePolicy(type: HrPolicyDto['type'], payload: unknown): string {
  switch (type) {
    case 'statutory.in': {
      const p = payload as IndiaStatutoryDto;
      const states = Object.keys(p.pt).filter((k) => k !== 'DEFAULT');
      return [
        `EPF ${pct(p.epf.employeeRate)} + ${pct(p.epf.employerRate)} on up to ${formatINR(p.epf.wageCeiling)}${p.epf.capAtCeiling ? '' : ' (not capped)'}`,
        `ESI ${pct(p.esi.employeeRate)} + ${pct(p.esi.employerRate)} up to ${formatINR(p.esi.wageCeiling)} gross`,
        `PT ${describePtSlabs(p.pt['DEFAULT']?.slabs ?? [])}${states.length ? ` (+ ${states.join(', ')})` : ''}`,
      ].join(' · ');
    }
    case 'probation': {
      const p = payload as ProbationPolicyDto;
      return `${p.months === 0 ? 'No probation' : `${p.months} month${p.months === 1 ? '' : 's'} probation`} · notice ${p.noticeDays} days`;
    }
    case 'payCycle': {
      const p = payload as PayCyclePolicyDto;
      return `A day's pay: ${PRORATION_LABEL[p.prorationBasis].toLowerCase()} · paid on the ${ordinal(p.payDay)}`;
    }
    case 'incomeTax': {
      const p = payload as {
        enabled: boolean;
        slabs: Array<{ from: number; rate: number }>;
        standardDeduction: number;
        rebateLimit: number;
        cess: number;
      };
      if (!p.enabled) return 'Off: no TDS taken';
      const top = p.slabs.at(-1);
      return `New regime · standard deduction ${formatINR(p.standardDeduction)} · nothing on taxable income up to ${formatINR(p.rebateLimit)} · ${p.slabs.length} slabs up to ${top ? `${+(top.rate * 100).toFixed(2)}%` : '—'} · ${+(p.cess * 100).toFixed(2)}% cess`;
    }
    case 'overtime': {
      const p = payload as OvertimePolicyDto;
      if (p.mode === 'OFF') return 'Overtime is not paid';
      return `Paid ${formatINR(p.ratePerHour)} an hour after ${+(p.standardMinutes / 60).toFixed(2)}h a day, and for every hour on a weekly off or holiday${overtimeCountWords(p)}`;
    }
    case 'leaveEntitlement': {
      const p = payload as {
        overrides: Array<{
          typeCode: string;
          eligible?: boolean;
          accrualDays?: number;
          carryForwardMax?: number | null;
          tenureBonus?: unknown[];
        }>;
      };
      if (p.overrides.length === 0) return 'Same as each leave type';
      return p.overrides
        .map((o) =>
          o.eligible === false
            ? `${o.typeCode} not for them`
            : [
                `${o.typeCode}${o.accrualDays !== undefined ? ` ${o.accrualDays} days` : ''}`,
                o.carryForwardMax === null
                  ? 'all carries over'
                  : o.carryForwardMax !== undefined
                    ? `carry ${o.carryForwardMax}`
                    : null,
                o.tenureBonus?.length ? 'tenure bonus' : null,
              ]
                .filter(Boolean)
                .join(', '),
        )
        .join(' · ');
    }
    case 'leaveYear': {
      const m = (payload as { startMonth: number }).startMonth;
      const name = (n: number) =>
        new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(
          new Date(Date.UTC(2000, n - 1, 1)),
        );
      return `${name(m)} to ${name(m === 1 ? 12 : m - 1)}`;
    }
    case 'weeklyOff':
      return `Every ${describeWeeklyOff((payload as WeeklyOffPolicyDto).rule)}`;
    case 'attendance': {
      const p = payload as AttendancePolicyDto;
      const day =
        p.fullDayHours > 0
          ? `full day at ${p.fullDayHours}h${p.halfDayHours > 0 ? `, half day at ${p.halfDayHours}h` : ''}`
          : 'any check-in is a full day';
      return `${day} · late after ${p.shiftStart} + ${p.graceMinutes} min · no check-out counts as a ${p.missingCheckout === 'HALF' ? 'half' : 'full'} day`;
    }
  }
}

// ---- weekly off builder ----

export const WEEKDAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
export type WeekdayCode = (typeof WEEKDAY_CODES)[number];
/** Per weekday: not off, every week (empty), or which weeks of the month (1–5). */
export type WeeklyOffPick = Partial<Record<WeekdayCode, number[]>>;

/** `SUN; SAT:1,3` → { SUN: [], SAT: [1, 3] }. Unknown parts are ignored. */
export function parseOffRule(rule: string): WeeklyOffPick {
  const out: WeeklyOffPick = {};
  for (const part of rule
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const [day, nth] = part.toUpperCase().split(':');
    if (!WEEKDAY_CODES.includes(day as WeekdayCode)) continue;
    const weeks = (nth ?? '')
      .split(',')
      .map((n) => Number(n.trim()))
      .filter((n) => n >= 1 && n <= 5);
    out[day as WeekdayCode] = [...new Set(weeks)].sort();
  }
  return out;
}

/** The inverse, in weekday order: { SAT: [3, 1], SUN: [] } → `SUN; SAT:1,3`. */
export function offRuleText(pick: WeeklyOffPick): string {
  return WEEKDAY_CODES.filter((d) => pick[d] !== undefined)
    .map((d) => (pick[d]!.length ? `${d}:${[...pick[d]!].sort().join(',')}` : d))
    .join('; ');
}

export const scopeLabel = (v: HrPolicyVersionDto): string =>
  v.scope.level === 'ORG'
    ? 'Everyone'
    : `${v.scope.level.toLowerCase().replace('_', ' ')}: ${v.scope.ref}`;

/** Org-wide versions only, oldest first, for the "Always … / From …" timeline. */
export const orgTimeline = (p: HrPolicyDto): HrPolicyVersionDto[] =>
  p.versions
    .filter((v) => v.scope.level === 'ORG')
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

/** Checks PT slabs as the API will, so the form can say what is wrong before saving. */
export function ptSlabProblem(slabs: IndiaStatutoryDto['pt'][string]['slabs']): string | null {
  for (let i = 0; i < slabs.length; i++) {
    const s = slabs[i]!;
    if (![s.from, s.amount].every(Number.isFinite) || (s.to !== null && !Number.isFinite(s.to)))
      return `Slab ${i + 1}: fill in every amount`;
    if (s.to !== null && s.to < s.from) return `Slab ${i + 1}: "to" is below "from"`;
    if (i < slabs.length - 1) {
      if (s.to === null) return `Slab ${i + 1}: only the last slab can be "and above"`;
      if (slabs[i + 1]!.from !== s.to + 1)
        return `Slab ${i + 2} must start at ${formatINR(s.to + 1)}`;
    }
  }
  return null;
}

/** A new slab after the last one: starts right after it. */
export function nextSlab(
  slabs: IndiaStatutoryDto['pt'][string]['slabs'],
): IndiaStatutoryDto['pt'][string]['slabs'] {
  const last = slabs.at(-1);
  if (!last) return [{ from: 0, to: null, amount: 0 }];
  const closed = { ...last, to: last.to ?? last.from + 4999 };
  return [...slabs.slice(0, -1), closed, { from: closed.to + 1, to: null, amount: last.amount }];
}

/** What HR settings is made of, grouped the way people think about it. */
export type SettingsSectionId =
  | 'departments'
  | 'roles'
  | 'salary'
  | 'statutory'
  | 'statutoryPt'
  | 'gratuity'
  | 'payCycle'
  | 'incomeTax'
  | 'attendance'
  | 'weeklyOff'
  | 'holidays'
  | 'overtime'
  | 'leaveTypes'
  | 'leaveEntitlement'
  | 'leaveYear'
  | 'probation'
  | 'employeeCode'
  | 'documentTypes'
  | 'letterTemplates'
  | 'locations'
  | 'devices';

/** A section is a policy (its id is the policy type) or one of the panels. */
export interface SettingsItem {
  id: SettingsSectionId;
  label: string;
  /** One line shown on the category's list of screens. */
  description: string;
  policy?: HrPolicyType;
  /** Edit only these blocks of the rule (one rule split across tabs): statutory titles. */
  sections?: string[];
  /** Show the form straight away instead of behind a "change" button. */
  inline?: boolean;
  /** Show only these lines of the rule (one rule split across tabs). */
  only?: string[];
}
export interface SettingsGroup {
  /** In the address: `?group=time`. */
  slug: string;
  label: string;
  description: string;
  /** `rows`: a list of screens (id, title, description, ›); `cards`: a landing page of cards, never auto-opening an item; `tabs`: it opens on its first tab. */
  layout: 'rows' | 'tabs' | 'cards';
  /** A grey note under the list of screens. */
  note?: string;
  items: SettingsItem[];
}

export const SETTINGS_GROUPS: SettingsGroup[] = [
  {
    slug: 'organisation',
    label: 'Organisation',
    description: 'Departments, work locations, employee codes and roles.',
    layout: 'tabs',
    items: [
      { id: 'departments', label: 'Departments', description: 'The groups people belong to.' },
      { id: 'locations', label: 'Work locations', description: 'Office, factory and site, and the machines at each.' },
      { id: 'employeeCode', label: 'Employee code', description: 'The format of new employee codes.' },
      { id: 'roles', label: 'Roles', description: 'The fixed staff roles and how many people hold each.' },
    ],
  },
  {
    slug: 'employment',
    label: 'Employment policies',
    description: 'Probation and notice for new joiners.',
    layout: 'tabs',
    items: [
      { id: 'probation', label: 'Probation & notice', description: 'Probation length and the notice period.', policy: 'probation' },
    ],
  },
  {
    slug: 'time',
    label: 'Time & attendance',
    description: 'Attendance rules, weekly offs, holidays, overtime and biometric machines.',
    layout: 'cards',
    items: [
      { id: 'attendance', label: 'Shifts', description: 'Start time, late and half-day rules.', policy: 'attendance' },
      { id: 'weeklyOff', label: 'Weekly days off', description: 'Which days of the week the company is closed.', policy: 'weeklyOff' },
      { id: 'holidays', label: 'Holidays', description: 'The company holiday calendar.' },
      { id: 'overtime', label: 'Overtime', description: 'Whether overtime is paid, and at what rate.', policy: 'overtime' },
      { id: 'devices', label: 'Biometric machines', description: 'Connect the device API and map employees.' },
    ],
  },
  {
    slug: 'leave',
    label: 'Leave',
    description: 'Leave types, entitlement by role and the leave year.',
    layout: 'tabs',
    items: [
      { id: 'leaveTypes', label: 'Leave types', description: 'Casual, sick, earned and unpaid leave.' },
      { id: 'leaveEntitlement', label: 'Leave by role', description: 'Days a year for each role.', policy: 'leaveEntitlement' },
      { id: 'leaveYear', label: 'Leave year', description: 'When the leave year starts.', policy: 'leaveYear' },
    ],
  },
  {
    slug: 'payroll',
    label: 'Salary & payroll',
    description: 'Salary structures, components and the pay cycle.',
    layout: 'tabs',
    items: [
      { id: 'salary', label: 'Salary structure', description: 'Choose a ready-made structure and adjust components.' },
      { id: 'payCycle', label: 'Pay cycle', description: 'Payroll month, proration and payment date.', policy: 'payCycle' },
    ],
  },
  {
    slug: 'statutory',
    label: 'Statutory compliance',
    description: 'EPF, ESI, professional tax and income tax (TDS).',
    layout: 'tabs',
    items: [
      { id: 'statutory', label: 'PF & ESIC', description: 'Contribution rates and wage ceilings.', policy: 'statutory.in', only: ['EPF', 'ESI'], sections: ['EPF', 'ESI'], inline: true },
      { id: 'statutoryPt', label: 'Professional tax & LWF', description: 'State-specific slabs and contribution schedules.', policy: 'statutory.in', only: ['Professional tax', 'Labour welfare fund'], sections: ['Professional tax', 'Labour Welfare Fund'], inline: true },
      { id: 'incomeTax', label: 'Income tax (TDS)', description: 'Maintain financial-year-specific salary TDS settings.', policy: 'incomeTax', inline: true },
      { id: 'gratuity', label: 'Gratuity & wages', description: 'Gratuity ceiling and the minimum Basic + DA share of gross.', policy: 'statutory.in', only: ['Gratuity cap', 'Basic + DA at least'], sections: ['Gratuity', 'Code on Wages'], inline: true },
    ],
  },
  {
    slug: 'documents',
    label: 'Document templates',
    description: 'The documents asked for when someone joins.',
    layout: 'tabs',
    items: [
      { id: 'documentTypes', label: 'Documents', description: 'Which documents are asked for, and which are required.' },
      { id: 'letterTemplates', label: 'Letter templates', description: 'Approved reusable wording for HR letters.' },
    ],
  },
];

export const SETTINGS_ITEMS = SETTINGS_GROUPS.flatMap((g) => g.items);

/** The category named in the address (`?group=`), or null. */
export const masterGroup = (slug: string | null | undefined): SettingsGroup | null =>
  SETTINGS_GROUPS.find((g) => g.slug === slug) ?? null;

/** The section named in the address, or null (the Masters overview lists the groups). */
export const masterSection = (id: string | null | undefined): SettingsSectionId | null =>
  SETTINGS_ITEMS.find((i) => i.id === id)?.id ?? null;

/** Policies that are one plain company value with no start date (the rest still have dated changes). */
export const SIMPLE_POLICY_TYPES: readonly HrPolicyType[] = ['probation', 'attendance', 'weeklyOff', 'overtime', 'leaveYear', 'leaveEntitlement', 'payCycle', 'statutory.in', 'incomeTax'];

/** The line under the page title on Shifts and Weekly days off. */
export const MONTH_START_NOTE =
  'Changes start from the month you pick; earlier months keep the old rule';

/** Whether a screen's rule starts from a chosen month (Shifts, Weekly days off). */
export const startsFromMonth = (policy: HrPolicyType | undefined): boolean =>
  policy === 'attendance' || policy === 'weeklyOff';

/** The page header's line: the dated-changes sentence, or the month note on Shifts/Weekly days off. */
export function headerRule(group: SettingsGroup, item?: SettingsItem): string {
  if (groupHasDates(group))
    return `${group.description} Each change starts on a date you choose; months already paid keep the rules they were paid under.`;
  return startsFromMonth(item?.policy) ? `${group.description} ${MONTH_START_NOTE}.` : group.description;
}

/** `YYYY-MM-01` for each of the `count` months after the one `today` (`YYYY-MM-DD`) is in. */
export function nextMonthStarts(today: string, count = 12): string[] {
  const [y, m] = today.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const t = y * 12 + (m - 1) + 1 + i;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`;
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** `Jan 2027` from a `YYYY-MM-DD`. */
export const monthLabel = (date: string): string => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

/** The rule coming up: the one ORG version that starts after `today`, if any. */
export const upcomingRule = (p: HrPolicyDto, today: string): HrPolicyVersionDto | null =>
  orgTimeline(p).find((v) => v.effectiveFrom > today) ?? null;

/** Whether a category still has policies that start on a date. */
export const groupHasDates = (g: SettingsGroup): boolean =>
  g.items.some((i) => i.policy && !SIMPLE_POLICY_TYPES.includes(i.policy));

export interface PolicyFact {
  label: string;
  value: string;
}

/** A rule as a short list of "label: value" lines, easier to scan than one long sentence. */
export function policyFacts(type: HrPolicyType, payload: unknown): PolicyFact[] {
  switch (type) {
    case 'statutory.in': {
      const p = payload as IndiaStatutoryDto;
      const states = Object.keys(p.pt).filter((k) => k !== 'DEFAULT');
      return [
        {
          label: 'EPF',
          value: `${pct(p.epf.employeeRate)} from the employee + ${pct(p.epf.employerRate)} from the employer, on wages up to ${formatINR(p.epf.wageCeiling)}${p.epf.capAtCeiling ? '' : ' (not capped)'}`,
        },
        {
          label: 'ESI',
          value: `${pct(p.esi.employeeRate)} + ${pct(p.esi.employerRate)}, for gross up to ${formatINR(p.esi.wageCeiling)} a month`,
        },
        {
          label: 'Professional tax',
          value: `${describePtSlabs(p.pt['DEFAULT']?.slabs ?? [])}${states.length ? `; own bands for ${states.join(', ')}` : ''}`,
        },
        ...(p.lwf && Object.keys(p.lwf).length
          ? [{ label: 'Labour welfare fund', value: Object.keys(p.lwf).join(', ') }]
          : []),
        { label: 'Gratuity cap', value: formatINR(p.gratuityCap ?? 2000000) },
        { label: 'Basic + DA at least', value: `${pct(p.minWageShare)} of gross` },
      ];
    }
    case 'probation': {
      const p = payload as ProbationPolicyDto;
      return [
        {
          label: 'Probation',
          value:
            p.months === 0 ? 'None' : `${p.months} month${p.months === 1 ? '' : 's'} from joining`,
        },
        { label: 'Notice period', value: `${p.noticeDays} days` },
      ];
    }
    case 'payCycle': {
      const p = payload as PayCyclePolicyDto;
      return [
        {
          label: "A day's pay",
          value: `Monthly salary ÷ ${PRORATION_LABEL[p.prorationBasis].toLowerCase()}`,
        },
        { label: 'Salaries paid on', value: `the ${ordinal(p.payDay)} of the next month` },
      ];
    }
    case 'incomeTax': {
      const p = payload as IncomeTaxPolicyDto;
      if (!p.enabled) return [{ label: 'TDS', value: 'Off: none is taken' }];
      return [
        { label: 'TDS', value: 'Taken from salaried staff each month' },
        { label: 'Standard deduction', value: formatINR(p.standardDeduction) },
        { label: 'No tax up to', value: `${formatINR(p.rebateLimit)} of taxable income` },
        {
          label: 'Slabs',
          value: `${p.slabs.length}, up to ${pct(Math.max(...p.slabs.map((s) => s.rate)))}`,
        },
        { label: 'Cess', value: pct(p.cess) },
      ];
    }
    default:
      return describePolicy(type, payload)
        .split(' · ')
        .map((value) => ({ label: '', value }));
  }
}
