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
      return `${p.months === 0 ? 'No probation' : `${p.months} month${p.months === 1 ? '' : 's'} probation`} · notice ${p.noticeDaysOnProbation} days on probation, ${p.noticeDaysConfirmed} after`;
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
      const x = (n: number) => `${+n.toFixed(2)}×`;
      const base =
        p.rateBase === 'FIXED'
          ? `${formatINR(p.fixedPerHour)} an hour`
          : `${p.rateBase === 'WAGES' ? 'Basic + DA' : 'gross'} ÷ ${p.divisorDays === 'WORKING' ? 'working days' : p.divisorDays} ÷ ${+(p.standardMinutes / 60).toFixed(2)}h`;
      return `Paid after ${+(p.standardMinutes / 60).toFixed(2)}h a day: ${x(p.multipliers.WORKING_DAY)} working days, ${x(p.multipliers.WEEKLY_OFF)} weekly off, ${x(p.multipliers.HOLIDAY)} holidays · ${base}`;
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
      const late =
        p.lateMarksPerHalfDay > 0
          ? `every ${p.lateMarksPerHalfDay} late marks cost a half day`
          : 'late marks cost nothing';
      const hours = p.shiftEnd ? `${p.name} ${p.shiftStart}–${p.shiftEnd}${p.breakMinutes > 0 ? `, ${p.breakMinutes} min break` : ''}${p.useShiftHours ? ', counted by shift hours' : ''} · ` : '';
      return `${hours}${day} · late after ${p.shiftStart} + ${p.graceMinutes} min, ${late} · no check-out counts as a ${p.missingCheckout === 'HALF' ? 'half' : 'full'} day`;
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
  | 'presets'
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
  | 'designations'
  | 'roles'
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
  /** `rows`: the category is a list of screens (id, title, description, ›); `tabs`: it opens on its first tab. */
  layout: 'rows' | 'tabs';
  /** A grey note under the list of screens. */
  note?: string;
  items: SettingsItem[];
}

export const SETTINGS_GROUPS: SettingsGroup[] = [
  {
    slug: 'organisation',
    label: 'Organisation',
    description: 'Departments, designations, roles, work locations and employee codes.',
    layout: 'tabs',
    items: [
      { id: 'departments', label: 'Departments', description: 'The groups people belong to, each with a head.' },
      { id: 'designations', label: 'Designations', description: 'Map a job title to its default role and rules.' },
      { id: 'roles', label: 'Roles', description: 'What each kind of employee can open in the app.' },
      { id: 'locations', label: 'Work locations', description: 'Office, factory and site, and the machines at each.' },
      { id: 'employeeCode', label: 'Employee code', description: 'The format of new employee codes.' },
    ],
  },
  {
    slug: 'employment',
    label: 'Employment policies',
    description: 'Probation and notice for new joiners.',
    layout: 'tabs',
    items: [
      { id: 'presets', label: 'Presets', description: 'The rules each designation starts with.' },
      { id: 'probation', label: 'Probation & notice', description: 'Probation length and notice periods.', policy: 'probation' },
    ],
  },
  {
    slug: 'time',
    label: 'Time & attendance',
    description: 'Attendance rules, weekly offs, holidays, overtime and biometric machines.',
    layout: 'rows',
    items: [
      { id: 'attendance', label: 'Shifts', description: 'Set work hours and late / half-day rules.', policy: 'attendance' },
      { id: 'weeklyOff', label: 'Weekly days off', description: 'Create reusable weekly-off patterns.', policy: 'weeklyOff' },
      { id: 'holidays', label: 'Holidays', description: 'Maintain the company holiday calendar.' },
      { id: 'overtime', label: 'Overtime', description: 'Define eligibility and rates.', policy: 'overtime' },
      { id: 'devices', label: 'Biometric machines', description: 'Connect the device API and map employees.' },
    ],
  },
  {
    slug: 'leave',
    label: 'Leave',
    description: 'Leave types, entitlement by designation and the leave year.',
    layout: 'tabs',
    items: [
      { id: 'leaveTypes', label: 'Leave types', description: 'Casual, sick, earned and unpaid leave.' },
      { id: 'leaveEntitlement', label: 'Leave by designation', description: 'Days a year for each designation.', policy: 'leaveEntitlement' },
      { id: 'leaveYear', label: 'Leave year', description: 'When the leave year starts.', policy: 'leaveYear' },
    ],
  },
  {
    slug: 'payroll',
    label: 'Salary & payroll',
    description: 'Salary structures, components and the pay cycle.',
    layout: 'rows',
    items: [
      { id: 'salary', label: 'Salary structure', description: 'Choose a ready-made structure and adjust components.' },
      { id: 'payCycle', label: 'Pay cycle', description: 'Payroll month, proration and payment date.', policy: 'payCycle' },
    ],
  },
  {
    slug: 'statutory',
    label: 'Statutory compliance',
    description: 'EPF, ESI, professional tax and income tax (TDS).',
    layout: 'rows',
    note: 'No statutory rates have been assumed as current. Enter verified, effective-dated values approved by your CA or compliance team. Salaries already set keep their figures until their CTC is re-applied.',
    items: [
      { id: 'statutory', label: 'PF & ESIC', description: 'Contribution rates and wage ceilings.', policy: 'statutory.in', only: ['EPF', 'ESI'], sections: ['EPF', 'ESI'], inline: true },
      { id: 'statutoryPt', label: 'Professional tax & LWF', description: 'State-specific slabs and contribution schedules.', policy: 'statutory.in', only: ['Professional tax', 'Labour welfare fund'], sections: ['Professional tax', 'Labour Welfare Fund'], inline: true },
      { id: 'incomeTax', label: 'Income tax (TDS)', description: 'Maintain financial-year-specific salary TDS settings.', policy: 'incomeTax', inline: true },
      { id: 'gratuity', label: 'Gratuity & bonus', description: 'Gratuity ceiling and the minimum Basic + DA share of gross.', policy: 'statutory.in', only: ['Gratuity cap', 'Basic + DA at least'], sections: ['Gratuity', 'Code on Wages'], inline: true },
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

/** The section named in the address, or null (the Masters overview lists the groups). */
/** A shift's values as table cells for the Shifts screen. */
export function shiftCells(payload: unknown): { name: string; hours: string; breakText: string; grace: string; fullDay: string; halfDay: string } {
  const p = payload as AttendancePolicyDto;
  return {
    name: p.name ?? 'General',
    hours: p.shiftEnd ? `${p.shiftStart} – ${p.shiftEnd}` : `${p.shiftStart} –`,
    breakText: p.breakMinutes > 0 ? `${p.breakMinutes} min` : '—',
    grace: `${p.graceMinutes} min`,
    fullDay: p.useShiftHours && p.shiftEnd ? 'Shift hours' : p.fullDayHours > 0 ? `${p.fullDayHours} h` : 'Any check-in',
    halfDay: p.useShiftHours && p.shiftEnd ? (p.halfDayHours > 0 ? `${p.halfDayHours} h` : 'Half the shift') : p.halfDayHours > 0 ? `${p.halfDayHours} h` : 'Any',
  };
}

/** The category named in the address (`?group=`), or null. */
export const masterGroup = (slug: string | null | undefined): SettingsGroup | null =>
  SETTINGS_GROUPS.find((g) => g.slug === slug) ?? null;

export const masterSection = (id: string | null | undefined): SettingsSectionId | null =>
  SETTINGS_ITEMS.find((i) => i.id === id)?.id ?? null;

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
        { label: 'Notice on probation', value: `${p.noticeDaysOnProbation} days` },
        { label: 'Notice after confirmation', value: `${p.noticeDaysConfirmed} days` },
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

const CHIP_LABEL: Partial<Record<HrPolicyType, string>> = {
  leaveEntitlement: 'leave',
  overtime: 'overtime',
  weeklyOff: 'weekly off',
  attendance: 'attendance',
  probation: 'probation',
};

/** The rules that have a version of their own for a designation, each with the section that edits it. */
export function designationRuleChips(
  policies: Array<{
    type: HrPolicyType;
    versions: Array<{ scope: { level: string; ref: string | null } }>;
  }>,
  name: string,
): Array<{ section: string; label: string }> {
  return policies.flatMap((p) => {
    const label = CHIP_LABEL[p.type];
    const section = SETTINGS_ITEMS.find((i) => i.policy === p.type)?.id;
    return label &&
      section &&
      p.versions.some((v) => v.scope.level === 'DESIGNATION' && v.scope.ref === name)
      ? [{ section, label }]
      : [];
  });
}
