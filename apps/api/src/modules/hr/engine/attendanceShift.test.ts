import { describe, expect, it } from 'vitest';
import { attendancePolicySchema } from '@vastu/contracts';

const base = { shiftStart: '10:00', graceMinutes: 15, fullDayHours: 8, halfDayHours: 4, missingCheckout: 'FULL' as const };

describe('the shift rule', () => {
  it('keeps only start, grace, full and half day hours and the missing check-out rule', () => {
    expect(attendancePolicySchema.parse(base)).toEqual(base);
  });
  it('rules saved with the old shift fields still parse; the old fields are dropped', () => {
    const old = { ...base, name: 'Factory', shiftEnd: '18:00', breakMinutes: 60, useShiftHours: true, lateMarksPerHalfDay: 3 };
    expect(attendancePolicySchema.parse(old)).toEqual(base);
  });
  it('rejects a start that is not HH:MM', () => {
    expect(attendancePolicySchema.safeParse({ ...base, shiftStart: '9am' }).success).toBe(false);
  });
});
