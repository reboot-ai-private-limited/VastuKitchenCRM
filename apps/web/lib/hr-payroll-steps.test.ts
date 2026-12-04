import { describe, expect, it } from 'vitest';
import { defaultStep, isPayrollStep, payrollChecks, stepStates } from './hr-payroll-steps';

describe('payroll steps', () => {
  it('a draft starts at Prepare; finalized and paid runs open on the last step', () => {
    expect(defaultStep('DRAFT')).toBe('prepare');
    expect(defaultStep('FINALIZED')).toBe('pay');
    expect(defaultStep('PAID')).toBe('pay');
  });
  it('earlier steps read as done', () => {
    expect(stepStates('review', 'DRAFT')).toEqual({ prepare: 'done', adjust: 'done', review: 'current', pay: 'todo' });
    expect(stepStates('pay', 'FINALIZED').review).toBe('done');
  });
  it('only the four steps are accepted from the address', () => {
    expect(isPayrollStep('adjust')).toBe(true);
    expect(isPayrollStep('nope')).toBe(false);
    expect(isPayrollStep(null)).toBe(false);
  });
  it('counts what needs a look', () => {
    const r = { payslips: [{ warnings: [1, 2] }, { warnings: [] }], skipped: [1], notes: [] } as never;
    expect(payrollChecks(r)).toEqual({ warnings: 2, skipped: 1, notes: 0 });
  });
});
