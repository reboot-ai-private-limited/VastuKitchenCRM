import { describe, expect, it } from 'vitest';
import { attendancePolicySchema } from '@vastu/contracts';

const base = { shiftStart: '10:00', graceMinutes: 15, fullDayHours: 8, halfDayHours: 4, lateMarksPerHalfDay: 0, missingCheckout: 'FULL' as const };

describe('shift fields on the attendance rule', () => {
  it('rules saved before shifts existed still parse, with a name and no end', () => {
    expect(attendancePolicySchema.parse(base)).toMatchObject({ name: 'General', shiftEnd: null, breakMinutes: 0 });
  });
  it('keeps the name, end and break', () => {
    expect(attendancePolicySchema.parse({ ...base, name: 'Factory', shiftEnd: '18:00', breakMinutes: 60 })).toMatchObject({ name: 'Factory', shiftEnd: '18:00', breakMinutes: 60 });
  });
  it('a shift cannot end before it starts', () => {
    expect(attendancePolicySchema.safeParse({ ...base, shiftEnd: '09:00' }).success).toBe(false);
  });
});
