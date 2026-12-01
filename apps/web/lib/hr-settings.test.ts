import { describe, expect, it } from 'vitest';
import { describePolicy, nextSlab, offRuleText, parseOffRule, ptSlabProblem } from './hr-settings';

const slabs = [
  { from: 10000, to: 14999, amount: 110 },
  { from: 15000, to: 19999, amount: 130 },
  { from: 20000, to: null, amount: 150 },
];

describe('hr settings helpers', () => {
  it('describes policies in plain words', () => {
    expect(describePolicy('probation', { months: 6, noticeDaysOnProbation: 15, noticeDaysConfirmed: 30 })).toBe(
      '6 months probation · notice 15 days on probation, 30 after',
    );
    expect(describePolicy('payCycle', { prorationBasis: 'FIXED_30', payDay: 1 })).toContain('paid on the 1st');
    expect(describePolicy('payCycle', { prorationBasis: 'FIXED_30', payDay: 22 })).toContain('22nd');
    expect(describePolicy('payCycle', { prorationBasis: 'FIXED_30', payDay: 11 })).toContain('11th');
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
      describePolicy('attendance', { shiftStart: '10:00', graceMinutes: 15, fullDayHours: 0, halfDayHours: 0, lateMarksPerHalfDay: 0, missingCheckout: 'FULL' }),
    ).toBe('any check-in is a full day · late after 10:00 + 15 min, late marks cost nothing · no check-out counts as a full day');
  });
});
