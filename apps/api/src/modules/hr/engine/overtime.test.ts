import { describe, expect, it } from 'vitest';
import { DEFAULT_OVERTIME_POLICY as D, dayOvertime, hourlyRate, hoursText, monthCapBreached, overtimePay, summarizeOvertime, type OvertimePolicy } from './overtime.js';

const P: OvertimePolicy = { ...D, mode: 'PAY' };
const day = (date: string, workedMinutes: number | null, kind: 'WORKING_DAY' | 'WEEKLY_OFF' | 'HOLIDAY' = 'WORKING_DAY') => ({ date, workedMinutes, kind });

describe('overtime minutes of a day', () => {
  it('working day: beyond the standard day; under the minimum counts as none; rounded down', () => {
    expect(dayOvertime(day('2026-11-02', 480), P)).toBe(0);
    expect(dayOvertime(day('2026-11-02', 505), P)).toBe(0); // 25 min: under the 30
    expect(dayOvertime(day('2026-11-02', 510), P)).toBe(30);
    expect(dayOvertime(day('2026-11-02', 593), P)).toBe(105); // 113 → 105 (15-min steps)
    expect(dayOvertime(day('2026-11-02', 593), { ...P, roundTo: 0 })).toBe(113);
    expect(dayOvertime(day('2026-11-02', null), P)).toBe(0); // no check-out
  });
  it('weekly off and holiday: every minute worked', () => {
    expect(dayOvertime(day('2026-11-01', 250, 'WEEKLY_OFF'), P)).toBe(240);
    expect(dayOvertime(day('2026-11-05', 20, 'HOLIDAY'), P)).toBe(0); // under the minimum
  });
});

describe('month summary and caps', () => {
  const days = [
    day('2026-11-02', 600), // Mon: 120
    day('2026-11-03', 540), // Tue: 60
    day('2026-11-08', 300, 'WEEKLY_OFF'), // Sun (same week as the 2nd? no: week of 2 Nov ends 8 Nov) 300
    day('2026-11-10', 560), // Tue next week: 75 (80 → 75)
  ];
  it('by kind', () => {
    expect(summarizeOvertime(days, P).byKind).toEqual({ WORKING_DAY: 255, WEEKLY_OFF: 300, HOLIDAY: 0 });
  });
  it('lists the days and weeks over a cap, never clamping', () => {
    const s = summarizeOvertime(days, { ...P, caps: { dayMinutes: 100, weekMinutes: 400, monthMinutes: 500 } });
    expect(s.overDay).toEqual(['2026-11-02', '2026-11-08']);
    expect(s.overWeek).toEqual(['2026-11-02']); // Mon 2 Nov week: 120 + 60 + 300 = 480 > 400
    expect(s.byKind.WORKING_DAY).toBe(255);
    expect(monthCapBreached(555, { ...P, caps: { ...P.caps, monthMinutes: 500 } })).toBe(true);
    expect(monthCapBreached(555, P)).toBe(false);
  });
});

describe('rate and pay', () => {
  it('gross ÷ working days ÷ standard hours, times the multiplier of each kind', () => {
    // ₹26,000 a month, 26 working days, 8 h a day → ₹125 an hour.
    const rate = hourlyRate(P, 26000, 26);
    expect(rate).toBe(125);
    const p = { ...P, multipliers: { WORKING_DAY: 1.5, WEEKLY_OFF: 2, HOLIDAY: 2.5 } };
    // 2 h at 1.5× + 3 h at 2× = 375 + 750 = ₹1,125
    expect(overtimePay({ WORKING_DAY: 120, WEEKLY_OFF: 180, HOLIDAY: 0 }, rate, p)).toBe(112500);
  });
  it('other divisors and a fixed rate', () => {
    expect(hourlyRate({ ...P, divisorDays: 30 }, 30000, 25)).toBe(125);
    expect(hourlyRate({ ...P, divisorDays: 'WORKING' }, 24000, 0)).toBe(24000 / 26 / 8); // no working days known: 26
    expect(hourlyRate({ ...P, rateBase: 'FIXED', fixedPerHour: 90 }, 99999, 25)).toBe(90);
  });
  it('hours in words', () => {
    expect(hoursText(390)).toBe('6h 30m');
    expect(hoursText(45)).toBe('45m');
    expect(hoursText(120)).toBe('2h');
    expect(hoursText(0)).toBe('0m');
  });
});
