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

import { DEFAULT_ATTENDANCE_RULES as D, resolveDay, type AttendanceRules, type DayInput } from './attendance.js';

const TODAY = '2026-11-20';
const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const day = (inAt: string, outAt: string | null): DayInput => ({ date: '2026-11-02', weeklyOff: false, holiday: null, punch: { inMin: m(inAt), outMin: outAt ? m(outAt) : null } });
// 10:00–18:30 with a 30 minute break: an 8 hour shift.
const shift: AttendanceRules = { ...D, shiftStart: '10:00', shiftEnd: '18:30', breakMinutes: 30, graceMinutes: 15, useShiftHours: true };

describe('use shift hours', () => {
  it('a full shift is a full day, the break not counted as work', () => {
    const r = resolveDay(day('10:00', '18:30'), shift, TODAY);
    expect(r).toMatchObject({ status: 'PRESENT', workedMinutes: 480, leftEarly: false });
  });
  it('leaving early with under the full hours is a half day, and says so', () => {
    const r = resolveDay(day('10:00', '15:00'), shift, TODAY); // 5h span − 30m = 4h30m, half of 8h is 4h
    expect(r).toMatchObject({ status: 'HALF_DAY', paid: 0.5, leftEarly: true });
    expect(r.reason).toContain('left 15:00, shift ends 18:30');
  });
  it('under half the shift is absent', () => {
    expect(resolveDay(day('10:00', '13:00'), shift, TODAY)).toMatchObject({ status: 'ABSENT', paid: 0 });
  });
  it('HR’s own half-day hours win over half the shift', () => {
    const r = resolveDay(day('10:00', '14:00'), { ...shift, halfDayHours: 3 }, TODAY); // 3h30m worked: at least 3h, under 8h
    expect(r.status).toBe('HALF_DAY');
  });
  it('leaving within the grace of the end is not early', () => {
    expect(resolveDay(day('10:00', '18:20'), shift, TODAY).leftEarly).toBe(false);
  });
  it('a stay no longer than the break keeps its span (no break taken)', () => {
    expect(resolveDay(day('10:00', '10:20'), shift, TODAY).workedMinutes).toBe(20);
  });
  it('off by default: end and break change nothing', () => {
    const r = resolveDay(day('10:00', '15:00'), { ...shift, useShiftHours: false }, TODAY);
    expect(r).toMatchObject({ status: 'PRESENT', workedMinutes: 300, leftEarly: false });
  });
});

describe('the switch on the rule', () => {
  it('needs an end time and a break shorter than the shift', () => {
    expect(attendancePolicySchema.safeParse({ ...base, useShiftHours: true }).success).toBe(false);
    expect(attendancePolicySchema.safeParse({ ...base, useShiftHours: true, shiftEnd: '18:30', breakMinutes: 30 }).success).toBe(true);
    expect(attendancePolicySchema.safeParse({ ...base, useShiftHours: true, shiftEnd: '10:20', breakMinutes: 30 }).success).toBe(false);
  });
});
