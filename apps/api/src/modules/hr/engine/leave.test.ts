import { describe, expect, it } from 'vitest';
import { balanceOf, dueAccruals, dueYearEnds, leaveDays, leaveYearOf, type LeaveEntry, type LeaveTypeRules } from './leave.js';

const EL: LeaveTypeRules = { code: 'EL', paid: true, accrual: 'MONTHLY', accrualDays: 1.25, proRataOnJoin: true, carryForwardMax: 30, encashUnused: false };
const CL: LeaveTypeRules = { code: 'CL', paid: true, accrual: 'YEARLY', accrualDays: 12, proRataOnJoin: true, carryForwardMax: 0, encashUnused: false };
const none = new Set<string>();

describe('leave years', () => {
  it('calendar year and April–March', () => {
    expect(leaveYearOf('2026-11-05', 1)).toEqual({ label: '2026', start: '2026-01-01', end: '2026-12-31' });
    expect(leaveYearOf('2026-11-05', 4)).toEqual({ label: '2026-27', start: '2026-04-01', end: '2027-03-31' });
    expect(leaveYearOf('2027-02-10', 4).label).toBe('2026-27');
  });
});

describe('accruals', () => {
  it('monthly: pro-rata in the joining month, then the full amount on each 1st', () => {
    const due = dueAccruals(EL, '2026-09-16', '2026-11-20', 1, none);
    // September: 1.25 × 15/30 = 0.625 → 0.5 (rounded down to a half day)
    expect(due.map((e) => [e.date, e.days, e.key])).toEqual([
      ['2026-09-16', 0.5, 'ACC:2026-09'],
      ['2026-10-01', 1.25, 'ACC:2026-10'],
      ['2026-11-01', 1.25, 'ACC:2026-11'],
    ]);
  });

  it('never credits a period twice', () => {
    expect(dueAccruals(EL, '2026-09-16', '2026-11-20', 1, new Set(['ACC:2026-09', 'ACC:2026-10'])).map((e) => e.key)).toEqual(['ACC:2026-11']);
  });

  it('yearly: pro-rata by months left in the joining year, full on later years', () => {
    // Joined 10 Jul: Jul–Dec = 6 months → 6 days; then 12 on 1 Jan.
    const due = dueAccruals(CL, '2026-07-10', '2027-01-05', 1, none);
    expect(due.map((e) => [e.date, e.days])).toEqual([
      ['2026-07-10', 6],
      ['2027-01-01', 12],
    ]);
    // Joined after the 15th: that month does not count.
    expect(dueAccruals(CL, '2026-07-20', '2026-08-01', 1, none)[0]!.days).toBe(5);
  });

  it('nothing before joining, nothing for a type without a balance', () => {
    expect(dueAccruals(EL, '2027-01-01', '2026-11-20', 1, none)).toEqual([]);
    expect(dueAccruals({ ...EL, accrual: 'NONE' }, '2026-01-01', '2026-11-20', 1, none)).toEqual([]);
  });
});

describe('year end', () => {
  const credit = (code: string, date: string, days: number, key: string): LeaveEntry => ({ typeCode: code, date, kind: 'ACCRUAL', days, key, note: '' });

  it('lapses what is over the carry-forward limit, once', () => {
    const entries = [credit('CL', '2026-01-01', 12, 'ACC:2026'), { typeCode: 'CL', date: '2026-03-02', kind: 'USE' as const, days: -2, key: null, note: '' }];
    const ye = dueYearEnds(CL, entries, '2027-01-02', 1, none);
    expect(ye).toMatchObject([{ date: '2026-12-31', kind: 'CARRY_LAPSE', days: -10, key: 'YE:2026' }]);
    expect(dueYearEnds(CL, entries, '2027-01-02', 1, new Set(['YE:2026']))).toEqual([]);
    expect(balanceOf([...entries, ...ye], 'CL', '2027-01-02')).toBe(0);
  });

  it('carries up to the limit, encashes the rest when set, and records a no-op year end', () => {
    const big = [credit('EL', '2026-01-01', 40, 'ACC:x')];
    expect(dueYearEnds({ ...EL, encashUnused: true }, big, '2027-01-01', 1, none)).toMatchObject([{ kind: 'ENCASH', days: -10 }]);
    expect(dueYearEnds(EL, [credit('EL', '2026-01-01', 5, 'ACC:x')], '2027-01-01', 1, none)).toMatchObject([{ days: 0, key: 'YE:2026' }]);
  });

  it('does not touch the running year or unlimited carry-forward', () => {
    expect(dueYearEnds(CL, [credit('CL', '2026-01-01', 12, 'ACC:2026')], '2026-12-31', 1, none)).toEqual([]);
    expect(dueYearEnds({ ...EL, carryForwardMax: null }, [credit('EL', '2026-01-01', 99, 'ACC:x')], '2028-01-01', 1, none)).toEqual([]);
  });
});

describe('what a request costs', () => {
  const sunday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
  it('skips weekly offs and holidays unless the type counts them', () => {
    // Fri 6 Nov – Mon 9 Nov 2026: Sat, Sun, Mon → Sunday is free.
    expect(leaveDays('2026-11-06', '2026-11-09', false, sunday, false)).toEqual({ days: 3, dates: ['2026-11-06', '2026-11-07', '2026-11-09'] });
    expect(leaveDays('2026-11-06', '2026-11-09', false, sunday, true).days).toBe(4);
  });
  it('half a day, and nothing when the only day is off', () => {
    expect(leaveDays('2026-11-06', '2026-11-06', true, sunday, false).days).toBe(0.5);
    expect(leaveDays('2026-11-08', '2026-11-08', false, sunday, false).days).toBe(0);
  });
});
