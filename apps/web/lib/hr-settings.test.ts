import { describe, expect, it } from 'vitest';
import {
  designationRuleChips,
  describePolicy,
  nextSlab,
  offRuleText,
  parseOffRule,
  ptSlabProblem,
  SETTINGS_ITEMS,
  masterSection,
  policyFacts,
} from './hr-settings';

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
        noticeDaysOnProbation: 15,
        noticeDaysConfirmed: 30,
      }),
    ).toBe('6 months probation · notice 15 days on probation, 30 after');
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
        lateMarksPerHalfDay: 0,
        missingCheckout: 'FULL',
      }),
    ).toBe(
      'any check-in is a full day · late after 10:00 + 15 min, late marks cost nothing · no check-out counts as a full day',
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
  const base = {
    mode: 'PAY' as const,
    standardMinutes: 480,
    minMinutesToCount: 30,
    roundTo: 15 as const,
    multipliers: { WORKING_DAY: 1.5, WEEKLY_OFF: 2, HOLIDAY: 2 },
    rateBase: 'GROSS' as const,
    divisorDays: 'WORKING' as const,
    fixedPerHour: 0,
    caps: { dayMinutes: null, weekMinutes: null, monthMinutes: null },
  };
  it('in a line', () => {
    expect(describePolicy('overtime', { ...base, mode: 'OFF' })).toBe('Overtime is not paid');
    expect(describePolicy('overtime', base)).toBe(
      'Paid after 8h a day: 1.5× working days, 2× weekly off, 2× holidays · gross ÷ working days ÷ 8h',
    );
    expect(describePolicy('overtime', { ...base, rateBase: 'FIXED', fixedPerHour: 90 })).toContain(
      '₹90 an hour',
    );
  });
});

describe('settings sections', () => {
  it('opens the named section, or the first', () => {
    expect(masterSection('overtime')).toBe('overtime');
    expect(masterSection('designations')).toBe('designations');
    expect(masterSection('roles')).toBe('roles');
    expect(masterSection('employeeCode')).toBe('employeeCode');
    expect(masterSection('documentTypes')).toBe('documentTypes');
    expect(masterSection('nope')).toBeNull();
    expect(masterSection(null)).toBeNull();
  });
  it('every policy has a section; only the statutory rule is split across several', () => {
    const types = SETTINGS_ITEMS.flatMap((i) => (i.policy ? [i.policy] : []));
    const split = SETTINGS_ITEMS.filter((i) => i.policy === 'statutory.in');
    expect(split).toHaveLength(3);
    expect(split.every((i) => i.only && i.only.length > 0)).toBe(true);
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

describe('policy facts', () => {
  it('lists a pay cycle and probation as label / value lines', () => {
    expect(
      policyFacts('probation', { months: 6, noticeDaysOnProbation: 15, noticeDaysConfirmed: 30 }),
    ).toEqual([
      { label: 'Probation', value: '6 months from joining' },
      { label: 'Notice on probation', value: '15 days' },
      { label: 'Notice after confirmation', value: '30 days' },
    ]);
    expect(
      policyFacts('payCycle', { prorationBasis: 'WORKING_DAYS', payDay: 7 }).map((f) => f.label),
    ).toEqual(["A day's pay", 'Salaries paid on']);
  });
  it('splits other rules into lines', () => {
    expect(policyFacts('leaveYear', { startMonth: 1 }).every((f) => f.label === '')).toBe(true);
  });
});

describe('designation rule chips', () => {
  it('lists the rules a designation has of its own, with their sections', () => {
    const v = (level: string, ref: string | null) => ({ scope: { level, ref } });
    const policies = [
      {
        type: 'leaveEntitlement' as const,
        versions: [v('DESIGNATION', 'Telecaller'), v('ORG', null)],
      },
      { type: 'overtime' as const, versions: [v('DESIGNATION', 'Designer')] },
      { type: 'payCycle' as const, versions: [v('DESIGNATION', 'Telecaller')] },
    ];
    expect(designationRuleChips(policies, 'Telecaller')).toEqual([
      { section: 'leaveEntitlement', label: 'leave' },
    ]);
    expect(designationRuleChips(policies, 'Nobody')).toEqual([]);
  });
});
