import { describe, expect, it } from 'vitest';
import {
  describePolicy,
  nextSlab,
  offRuleText,
  parseOffRule,
  ptSlabProblem,
  SETTINGS_ITEMS,
  masterGroup,
  masterSection,
  groupHasDates,
  headerRule,
  monthLabel,
  nextMonthStarts,
  upcomingRule,
  MONTH_START_NOTE,
  policyFacts,
  overtimeExample,
} from './hr-settings';
import { overtimeFromHours, roundOvertime } from './hr-day-table';

const slabs = [
  { from: 10000, to: 14999, amount: 110 },
  { from: 15000, to: 19999, amount: 130 },
  { from: 20000, to: null, amount: 150 },
];

describe('hr settings helpers', () => {
  it('describes policies in plain words', () => {
    expect(
      describePolicy('probation', {
        months: 6,
        noticeDays: 30,
      }),
    ).toBe('6 months probation · notice 30 days');
    expect(describePolicy('payCycle', { prorationBasis: 'FIXED_30', payDay: 1 })).toContain(
      'paid on the 1st',
    );
    expect(describePolicy('payCycle', { prorationBasis: 'FIXED_30', payDay: 22 })).toContain(
      '22nd',
    );
    expect(describePolicy('payCycle', { prorationBasis: 'FIXED_30', payDay: 11 })).toContain(
      '11th',
    );
  });

  it('checks slabs like the API', () => {
    expect(ptSlabProblem(slabs)).toBeNull();
    expect(ptSlabProblem([{ ...slabs[0]!, to: null }, slabs[2]!])).toContain('only the last');
    expect(ptSlabProblem([slabs[0]!, { ...slabs[1]!, from: 15500 }])).toContain('must start at');
    expect(ptSlabProblem([{ from: NaN, to: null, amount: 1 }])).toContain('fill in');
  });

  it('adds a slab right after the last one', () => {
    const next = nextSlab(slabs);
    expect(next).toHaveLength(4);
    expect(next[2]).toEqual({ from: 20000, to: 24999, amount: 150 });
    expect(next[3]).toEqual({ from: 25000, to: null, amount: 150 });
    expect(ptSlabProblem(next)).toBeNull();
    expect(nextSlab([])).toEqual([{ from: 0, to: null, amount: 0 }]);
  });
});

describe('weekly off builder', () => {
  it('round-trips the rule text in weekday order', () => {
    expect(parseOffRule('SUN; SAT:3,1')).toEqual({ SUN: [], SAT: [1, 3] });
    expect(offRuleText({ SAT: [3, 1], SUN: [] })).toBe('SUN; SAT:1,3');
    expect(offRuleText(parseOffRule('thu:2; bad; SUN'))).toBe('SUN; THU:2');
  });

  it('describes weekly offs and attendance rules', () => {
    expect(describePolicy('weeklyOff', { rule: 'SUN; SAT:1,3' })).toBe('Every Sun + 1st/3rd Sat');
    expect(
      describePolicy('attendance', {
        shiftStart: '10:00',
        graceMinutes: 15,
        fullDayHours: 0,
        halfDayHours: 0,
        missingCheckout: 'FULL',
      }),
    ).toBe(
      'any check-in is a full day · late after 10:00 + 15 min · no check-out counts as a full day',
    );
  });
});

describe('income tax summary', () => {
  it('in a line', () => {
    expect(
      describePolicy('incomeTax', {
        enabled: false,
        slabs: [],
        standardDeduction: 0,
        rebateLimit: 0,
        cess: 0,
      }),
    ).toBe('Off: no TDS taken');
    expect(
      describePolicy('incomeTax', {
        enabled: true,
        slabs: [
          { from: 0, rate: 0 },
          { from: 400000, rate: 0.05 },
          { from: 2400000, rate: 0.3 },
        ],
        standardDeduction: 75000,
        rebateLimit: 1200000,
        cess: 0.04,
      }),
    ).toBe(
      'New regime · standard deduction ₹75,000 · nothing on taxable income up to ₹12,00,000 · 3 slabs up to 30% · 4% cess',
    );
  });
});

describe('leave entitlement summary', () => {
  it('in a line', () => {
    expect(describePolicy('leaveEntitlement', { overrides: [] })).toBe('Same as each leave type');
    expect(
      describePolicy('leaveEntitlement', {
        overrides: [
          { typeCode: 'CL', accrualDays: 18, carryForwardMax: 5 },
          { typeCode: 'SL', eligible: false },
          { typeCode: 'EL', tenureBonus: [{ afterYears: 3, extraDays: 1 }] },
        ],
      }),
    ).toBe('CL 18 days, carry 5 · SL not for them · EL, tenure bonus');
  });
});

describe('overtime summary', () => {
  const base = { mode: 'PAY' as const, standardMinutes: 480, ratePerHour: 100 };
  it('in a line', () => {
    expect(describePolicy('overtime', { ...base, mode: 'OFF' })).toBe('Overtime is not paid');
    expect(describePolicy('overtime', base)).toBe('Paid ₹100 an hour after 8h a day, and for every hour on a weekly off or holiday');
    expect(describePolicy('overtime', { ...base, standardMinutes: 540, ratePerHour: 250 })).toContain('₹250 an hour after 9h');
  });
});

describe('settings sections', () => {
  it('opens the named section or group, or none', () => {
    expect(masterSection('overtime')).toBe('overtime');
    expect(masterSection('roles')).toBe('roles');
    expect(masterSection('nope')).toBeNull();
    expect(masterSection(null)).toBeNull();
    expect(masterGroup('organisation')?.slug).toBe('organisation');
    expect(masterGroup('nope')).toBeNull();
  });
  it('every policy has a section', () => {
    const types = SETTINGS_ITEMS.flatMap((i) => (i.policy ? [i.policy] : []));
    expect([...new Set(types)].sort()).toEqual([
      'attendance',
      'incomeTax',
      'leaveEntitlement',
      'leaveYear',
      'overtime',
      'payCycle',
      'probation',
      'statutory.in',
      'weeklyOff',
    ]);
  });
});

describe('dated rules and the page header', () => {
  const group = (policy: 'overtime' | 'dated') => ({ slug: 'g', label: 'G', description: 'About G.', layout: 'rows' as const, items: [{ id: 'overtime' as const, label: 'x', description: 'x', policy: policy as never }] });
  it('a group with a policy that is not simple says changes start on a chosen date', () => {
    expect(groupHasDates(group('dated'))).toBe(true);
    expect(groupHasDates(group('overtime'))).toBe(false);
    expect(headerRule(group('dated'))).toContain('starts on a date you choose');
    expect(headerRule(group('overtime'))).toBe('About G.');
  });
  it('shifts and weekly days off start from a month', () => {
    const g = group('overtime');
    expect(headerRule(g, { id: 'attendance', label: 'x', description: 'x', policy: 'attendance' })).toBe(`About G. ${MONTH_START_NOTE}.`);
  });
  it('lists the next months and labels them', () => {
    expect(nextMonthStarts('2026-11-15', 3)).toEqual(['2026-12-01', '2027-01-01', '2027-02-01']);
    expect(nextMonthStarts('2026-12-31', 1)).toEqual(['2027-01-01']);
    expect(monthLabel('2027-01-01')).toBe('Jan 2027');
  });
  it('finds the rule coming up, if any', () => {
    const v = (effectiveFrom: string) => ({ scope: { level: 'ORG', ref: null }, effectiveFrom });
    const p = { type: 'incomeTax', versions: [v('2026-04-01'), v('2027-04-01')] } as never;
    expect(upcomingRule(p, '2026-11-01')?.effectiveFrom).toBe('2027-04-01');
    expect(upcomingRule(p, '2027-05-01')).toBeNull();
  });
});

describe('policy facts', () => {
  it('lists probation as label / value lines', () => {
    const facts = policyFacts('probation', { months: 6, noticeDays: 30 });
    expect(facts[0]).toEqual({ label: 'Probation', value: '6 months from joining' });
    expect(facts.map((f) => f.label)).toContain('Notice period');
  });
});

describe('overtime grace and blocks', () => {
  it('says what a grace and a block mean in numbers', () => {
    expect(overtimeExample({ graceMinutes: 0, stepMinutes: 1 })).toBe('Every minute over the standard day is paid.');
    expect(overtimeExample({ graceMinutes: 15, stepMinutes: 60 })).toBe('Example: 0h 15m over counts as nothing; 1h 15m over counts as 1h 00m; 1h 16m over counts as 2h 00m.');
  });
  it('describes the company rule with them', () => {
    const base = { mode: 'PAY', standardMinutes: 480, ratePerHour: 100 };
    expect(describePolicy('overtime', { ...base, graceMinutes: 15, stepMinutes: 60 })).toContain(', the first 15 minutes over are ignored, counted by the hour');
    expect(describePolicy('overtime', { ...base, graceMinutes: 0, stepMinutes: 1 })).not.toContain('ignored');
  });
  it('counts like the server: 1h15 is 1h, 1h16 is 2h', () => {
    expect([75, 76, 60, 10].map((m) => roundOvertime(m, 15, 60))).toEqual([60, 120, 60, 0]);
    expect(overtimeFromHours({ status: 'PRESENT', working: true }, 480 + 76, { standardMinutes: 480, graceMinutes: 15, stepMinutes: 60 })).toBe(120);
    expect(overtimeFromHours({ status: 'PRESENT', working: true }, 480 + 76, 480)).toBe(76);
  });
});
