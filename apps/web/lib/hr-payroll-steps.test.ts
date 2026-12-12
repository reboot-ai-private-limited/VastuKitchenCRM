import { describe, expect, it } from 'vitest';
import { defaultStep, isPayrollStep, payrollChecks, rowOf, stepStates } from './hr-payroll-steps';

describe('payroll steps', () => {
  it('a draft opens on the table; a finished run opens on the finalize list', () => {
    expect(defaultStep('DRAFT')).toBe('run');
    expect(defaultStep('FINALIZED')).toBe('finalize');
    expect(defaultStep('PAID')).toBe('finalize');
  });
  it('the second step reads as todo until the run is finalized', () => {
    expect(stepStates('run', 'DRAFT')).toEqual({ run: 'current', finalize: 'todo' });
    expect(stepStates('finalize', 'FINALIZED')).toEqual({ run: 'done', finalize: 'current' });
  });
  it('only the two steps are accepted from the address', () => {
    expect(isPayrollStep('finalize')).toBe(true);
    expect(isPayrollStep('adjust')).toBe(false);
    expect(isPayrollStep(null)).toBe(false);
  });
  it('counts what needs a look', () => {
    const r = { payslips: [{ warnings: [1, 2] }, { warnings: [] }], skipped: [1], notes: [] } as never;
    expect(payrollChecks(r)).toEqual({ warnings: 2, skipped: 1, notes: 0 });
  });
  it('a plain fixed salary counts as basic', () => {
    const p = {
      days: { workingDays: 25, present: 9, halfDays: 0, leave: 0, lopDays: 16 },
      lines: [{ code: 'SALARY', name: 'Salary', kind: 'EARNING', amount: 864000 }],
      adjustments: [],
      overtime: { allowed: false, effective: { WORKING_DAY: 0, WEEKLY_OFF: 0, HOLIDAY: 0 }, system: { WORKING_DAY: 450, WEEKLY_OFF: 0, HOLIDAY: 0 } },
      totals: { deductions: 0, net: 864000 },
      dayRows: [],
    } as never;
    expect(rowOf(p)).toMatchObject({ basic: 864000, allowances: 0, overtimeOff: true, paidWorking: 9 });
  });
  it('splits a payslip into the table columns', () => {
    const p = {
      days: { workingDays: 26, present: 22, halfDays: 2, leave: 1, lopDays: 1 },
      lines: [
        { code: 'BASIC', name: 'Basic', kind: 'EARNING', amount: 100000 },
        { code: 'HRA', name: 'HRA', kind: 'EARNING', amount: 40000 },
        { code: 'PF', name: 'PF', kind: 'DEDUCTION', amount: 12000 },
      ],
      adjustments: [
        { label: 'Overtime: 4h', kind: 'EARNING', amount: 20000, auto: true },
        { label: 'Advance recovery', kind: 'DEDUCTION', amount: 30000, auto: true },
        { label: 'Bonus', kind: 'EARNING', amount: 5000, auto: false },
      ],
      overtime: { effective: { WORKING_DAY: 240, WEEKLY_OFF: 0, HOLIDAY: 0 }, system: { WORKING_DAY: 300, WEEKLY_OFF: 0, HOLIDAY: 0 }, dueAfter: { minutes: 60, amount: 5000 } },
      totals: { deductions: 42000, net: 123000 },
      dayRows: [],
    } as never;
    expect(rowOf(p)).toMatchObject({ worked: 23, basic: 100000, allowances: 45000, overtimePaid: 20000, overtimePaidMinutes: 240, overtimeDue: 5000, loan: 30000, net: 123000, changed: true, blocked: false });
  });
});
