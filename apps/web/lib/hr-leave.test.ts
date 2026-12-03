import { describe, expect, it } from 'vitest';
import { daysLabel, describeLeaveType, describeRule, rangeLabel } from './hr-leave';

describe('leave helpers', () => {
  it('days in words', () => {
    expect(daysLabel(1)).toBe('1 day');
    expect(daysLabel(0.5)).toBe('½ day');
    expect(daysLabel(2.5)).toBe('2½ days');
    expect(daysLabel(-3)).toBe('−3 days');
    expect(daysLabel(1.25)).toBe('1.25 days');
  });

  it('date ranges', () => {
    expect(rangeLabel({ from: '2026-11-13', to: '2026-11-13', halfDay: true })).toBe(
      '13 Nov 2026 (half day)',
    );
    expect(rangeLabel({ from: '2026-11-13', to: '2026-11-16', halfDay: false })).toBe(
      '13 – 16 Nov 2026',
    );
    expect(rangeLabel({ from: '2026-11-28', to: '2026-12-02', halfDay: false })).toBe(
      '28 Nov – 2 Dec 2026',
    );
    expect(rangeLabel({ from: '2026-12-30', to: '2027-01-02', halfDay: false })).toBe(
      '30 Dec 2026 – 2 Jan 2027',
    );
  });

  it('type rules in a line', () => {
    expect(
      describeLeaveType({
        paid: true,
        accrual: 'YEARLY',
        accrualDays: 12,
        carryForwardMax: 0,
        encashUnused: false,
        proRataOnJoin: true,
      }),
    ).toBe('12 days a year · pro-rata on joining · nothing carries over · paid');
    expect(
      describeLeaveType({
        paid: true,
        accrual: 'MONTHLY',
        accrualDays: 1.25,
        carryForwardMax: 30,
        encashUnused: true,
        proRataOnJoin: false,
      }),
    ).toBe('1.25 days a month · up to 30 days carry over, the rest paid out · paid');
    expect(
      describeLeaveType({
        paid: false,
        accrual: 'NONE',
        accrualDays: 0,
        carryForwardMax: null,
        encashUnused: false,
        proRataOnJoin: false,
      }),
    ).toBe('Unpaid, no balance kept');
  });
});

describe('rule line', () => {
  it('says where the number comes from', () => {
    expect(
      describeRule({ accrualDays: 12, carryForwardMax: 0, from: 'TYPE', fromName: null }),
    ).toBe('12 days a year');
    expect(
      describeRule({
        accrualDays: 18,
        carryForwardMax: 0,
        from: 'DESIGNATION',
        fromName: 'Senior Designer',
      }),
    ).toBe('18 days a year · from Senior Designer');
    expect(
      describeRule({ accrualDays: 24, carryForwardMax: 0, from: 'EMPLOYEE', fromName: 'Ravi' }),
    ).toBe('24 days a year · customised for this person');
    expect(
      describeRule(
        { accrualDays: 1.5, carryForwardMax: 30, from: 'TYPE', fromName: null },
        'MONTHLY',
      ),
    ).toBe('1½ days a month');
  });
});
