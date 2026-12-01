import { describe, expect, it } from 'vitest';
import { describePolicy, nextSlab, ptSlabProblem } from './hr-settings';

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
