import { describe, expect, it } from 'vitest';
import { buildLedger, DEFAULT_ATTENDANCE_RULES as D, resolveDay, summarize, type AttendanceRules, type DayInput } from './attendance.js';

const TODAY = '2026-11-20';
const day = (date: string, over: Partial<DayInput> = {}): DayInput => ({ date, weeklyOff: false, holiday: null, punch: null, ...over });
const punch = (inAt: string, outAt: string | null) => {
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return { inMin: m(inAt), outMin: outAt ? m(outAt) : null };
};
const strict: AttendanceRules = { ...D, shiftStart: '10:00', graceMinutes: 15, fullDayHours: 8, halfDayHours: 4, lateMarksPerHalfDay: 3, missingCheckout: 'HALF' };

describe('resolveDay with the default rules (how it has always worked)', () => {
  it('a check-in is a full day, short or late or without a check-out', () => {
    expect(resolveDay(day('2026-11-02', { punch: punch('12:30', '13:00') }), D, TODAY)).toMatchObject({ status: 'PRESENT', paid: 1, lop: 0, late: true });
    expect(resolveDay(day('2026-11-02', { punch: punch('09:00', null) }), D, TODAY)).toMatchObject({ status: 'PRESENT', reason: 'No check-out: counted as a full day' });
  });

  it('no punch: absent on a working day, paid on weekly offs and holidays, nothing yet in the future', () => {
    expect(resolveDay(day('2026-11-02'), D, TODAY)).toMatchObject({ status: 'ABSENT', paid: 0, lop: 1, working: true });
    expect(resolveDay(day('2026-11-01', { weeklyOff: true }), D, TODAY)).toMatchObject({ status: 'WEEKLY_OFF', paid: 1, lop: 0, working: false });
    expect(resolveDay(day('2026-11-03', { holiday: 'Diwali' }), D, TODAY)).toMatchObject({ status: 'HOLIDAY', reason: 'Diwali', working: false });
    expect(resolveDay(day(TODAY), D, TODAY)).toMatchObject({ status: 'FUTURE', lop: 0, reason: 'Today, not checked in yet' });
  });

  it('working on an off day is flagged, never late', () => {
    expect(resolveDay(day('2026-11-01', { weeklyOff: true, punch: punch('11:00', '15:00') }), D, TODAY)).toMatchObject({
      status: 'PRESENT',
      onOffDay: true,
      late: false,
      workedMinutes: 240,
    });
  });
});

describe('resolveDay with stricter rules', () => {
  it('hours decide full, half or absent', () => {
    expect(resolveDay(day('2026-11-02', { punch: punch('10:00', '18:00') }), strict, TODAY)).toMatchObject({ status: 'PRESENT', paid: 1 });
    expect(resolveDay(day('2026-11-02', { punch: punch('10:00', '15:00') }), strict, TODAY)).toMatchObject({ status: 'HALF_DAY', paid: 0.5, lop: 0.5 });
    expect(resolveDay(day('2026-11-02', { punch: punch('10:00', '12:00') }), strict, TODAY)).toMatchObject({ status: 'ABSENT', paid: 0, reason: expect.stringContaining('2h 00m') });
  });

  it('a past day with no check-out is a half day; today is not judged yet', () => {
    expect(resolveDay(day('2026-11-02', { punch: punch('10:00', null) }), strict, TODAY)).toMatchObject({ status: 'HALF_DAY' });
    expect(resolveDay(day(TODAY, { punch: punch('10:00', null) }), strict, TODAY)).toMatchObject({ status: 'PRESENT' });
  });

  it('grace: 10:15 is on time, 10:16 is late', () => {
    expect(resolveDay(day('2026-11-02', { punch: punch('10:15', '19:00') }), strict, TODAY).late).toBe(false);
    expect(resolveDay(day('2026-11-02', { punch: punch('10:16', '19:00') }), strict, TODAY).late).toBe(true);
  });

  it('leave: paid costs nothing, unpaid is loss of pay; a punch wins over leave', () => {
    expect(resolveDay(day('2026-11-02', { leave: { type: 'CL', fraction: 1, paid: true } }), D, TODAY)).toMatchObject({ status: 'LEAVE', paid: 1, lop: 0 });
    expect(resolveDay(day('2026-11-02', { leave: { type: 'LWP', fraction: 1, paid: false } }), D, TODAY)).toMatchObject({ paid: 0, lop: 1 });
    // Half a day: the other half is worked or lost.
    expect(resolveDay(day('2026-11-02', { leave: { type: 'CL', fraction: 0.5, paid: true } }), D, TODAY)).toMatchObject({ status: 'LEAVE', paid: 0.5, lop: 0.5 });
    expect(resolveDay(day('2026-11-02', { punch: punch('14:00', '18:00'), leave: { type: 'CL', fraction: 0.5, paid: true } }), D, TODAY)).toMatchObject({ paid: 1, lop: 0 });
    expect(resolveDay(day('2026-11-02', { punch: punch('14:00', '18:00'), leave: { type: 'LWP', fraction: 0.5, paid: false } }), D, TODAY)).toMatchObject({ paid: 0.5, lop: 0.5 });
    expect(resolveDay(day('2026-11-02', { punch: punch('10:00', '19:00'), leave: { type: 'CL', fraction: 1, paid: true } }), D, TODAY).status).toBe('PRESENT');
  });
});

describe('month: late marks and summary', () => {
  it('every 3rd late day becomes a half day', () => {
    const late = (d: string) => day(d, { punch: punch('10:30', '19:00') });
    const ledger = buildLedger(
      [late('2026-11-02'), late('2026-11-03'), late('2026-11-04'), late('2026-11-05'), late('2026-11-06'), late('2026-11-07')],
      strict,
      TODAY,
    );
    expect(ledger.map((d) => d.status)).toEqual(['PRESENT', 'PRESENT', 'HALF_DAY', 'PRESENT', 'PRESENT', 'HALF_DAY']);
    expect(ledger[2]!.reason).toContain('late mark 3');
  });

  it('summarises paid days and loss of pay', () => {
    const ledger = buildLedger(
      [
        day('2026-11-01', { weeklyOff: true }),
        day('2026-11-02', { punch: punch('10:00', '19:00') }),
        day('2026-11-03', { punch: punch('10:00', '14:00') }),
        day('2026-11-04'),
        day('2026-11-05', { holiday: 'Diwali' }),
        day('2026-11-25'),
      ],
      strict,
      TODAY,
    );
    expect(summarize(ledger)).toMatchObject({ days: 6, workingDays: 4, present: 1, halfDays: 1, absent: 1, weeklyOffs: 1, holidays: 1, lopDays: 1.5, paidDays: 3.5 });
  });
});
