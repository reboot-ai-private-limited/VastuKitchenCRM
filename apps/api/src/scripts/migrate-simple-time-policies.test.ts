import { describe, expect, it } from 'vitest';
import { attendancePolicySchema, overtimePolicySchema, weeklyOffPolicySchema } from '@vastu/contracts';
import { simpleAttendance, simplePayload, simpleWeeklyOff } from './migrate-simple-time-policies.js';

describe('migrating the time policies to plain company values', () => {
  it('shifts keep only the five fields', () => {
    const n = simpleAttendance({ name: 'Factory', shiftStart: '09:30', shiftEnd: '18:00', breakMinutes: 60, useShiftHours: true, graceMinutes: 10, fullDayHours: 8, halfDayHours: 4, lateMarksPerHalfDay: 3, missingCheckout: 'HALF' });
    expect(n).toEqual({ shiftStart: '09:30', graceMinutes: 10, fullDayHours: 8, halfDayHours: 4, missingCheckout: 'HALF' });
    expect(attendancePolicySchema.parse(n)).toEqual(n);
  });
  it('odd shift values fall back to the defaults', () => {
    expect(simpleAttendance({})).toEqual({ shiftStart: '10:00', graceMinutes: 15, fullDayHours: 0, halfDayHours: 0, missingCheckout: 'FULL' });
  });
  it('weekly off keeps the rule text', () => {
    expect(simpleWeeklyOff({ rule: 'sun; sat:1,3' })).toEqual({ rule: 'SUN; SAT:1,3' });
    expect(weeklyOffPolicySchema.parse(simpleWeeklyOff({}))).toEqual({ rule: 'SUN' });
  });
  it('overtime goes to a fixed rate an hour', () => {
    const n = simplePayload('overtime', { mode: 'PAY', standardMinutes: 540, multipliers: { WORKING_DAY: 2, WEEKLY_OFF: 2, HOLIDAY: 2.5 } });
    expect(n).toEqual({ mode: 'PAY', standardMinutes: 540, ratePerHour: 100 });
    expect(overtimePolicySchema.parse(n)).toEqual(n);
  });
});
