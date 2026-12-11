import { describe, expect, it } from 'vitest';
import { probationPolicySchema } from '@vastu/contracts';
import { pickCurrent, simpleProbation } from './migrate-simple-probation.js';

describe('migrating probation to one simple rule', () => {
  it('keeps the months and takes the notice after confirmation', () => {
    const n = simpleProbation({ months: 3, noticeDaysOnProbation: 15, noticeDaysConfirmed: 45 });
    expect(n).toEqual({ months: 3, noticeDays: 45 });
    expect(probationPolicySchema.parse(n)).toEqual(n);
  });
  it('a value already in the new shape survives, and odd ones are held in range', () => {
    expect(simpleProbation({ months: 2, noticeDays: 20 })).toEqual({ months: 2, noticeDays: 20 });
    expect(simpleProbation({})).toEqual({ months: 6, noticeDays: 30 });
    expect(simpleProbation({ months: 99, noticeDaysConfirmed: 999 })).toEqual({ months: 24, noticeDays: 365 });
  });
  it('picks the version in force today', () => {
    const v = [{ effectiveFrom: '2026-01-01' }, { effectiveFrom: '2026-06-01' }, { effectiveFrom: '2027-01-01' }];
    expect(pickCurrent(v, '2026-12-12')?.effectiveFrom).toBe('2026-06-01');
    expect(pickCurrent(v, '2025-01-01')?.effectiveFrom).toBe('2026-01-01');
    expect(pickCurrent([], '2026-12-12')).toBeNull();
  });
});
