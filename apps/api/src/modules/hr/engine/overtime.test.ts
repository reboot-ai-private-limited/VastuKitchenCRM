import { describe, expect, it } from 'vitest';
import { DEFAULT_OVERTIME_POLICY as D, countingFor, countWords, dayOvertime, roundOvertime, hoursText, multipliersOf, overtimePay, ratePerHourFor, summarizeOvertime, splitCarry, outstandingDue, payFromDue, type OvertimePolicy } from './overtime.js';

const P: OvertimePolicy = { ...D, mode: 'PAY' };
const day = (date: string, workedMinutes: number | null, kind: 'WORKING_DAY' | 'WEEKLY_OFF' | 'HOLIDAY' = 'WORKING_DAY') => ({ date, workedMinutes, kind });

describe('overtime minutes of a day', () => {
  it('working day: every minute beyond the standard day, no minimum and no rounding', () => {
    expect(dayOvertime(day('2026-11-02', 480), P)).toBe(0);
    expect(dayOvertime(day('2026-11-02', 505), P)).toBe(25);
    expect(dayOvertime(day('2026-11-02', 593), P)).toBe(113);
    expect(dayOvertime(day('2026-11-02', null), P)).toBe(0); // no check-out
  });
  it('weekly off and holiday: every minute worked', () => {
    expect(dayOvertime(day('2026-11-01', 250, 'WEEKLY_OFF'), P)).toBe(250);
    expect(dayOvertime(day('2026-11-05', 20, 'HOLIDAY'), P)).toBe(20);
  });
});

describe('month summary', () => {
  it('by kind', () => {
    const days = [day('2026-11-02', 600), day('2026-11-03', 540), day('2026-11-08', 300, 'WEEKLY_OFF'), day('2026-11-10', 560)];
    expect(summarizeOvertime(days, P).byKind).toEqual({ WORKING_DAY: 120 + 60 + 80, WEEKLY_OFF: 300, HOLIDAY: 0 });
  });
});

describe('rate and pay', () => {
  it('10 h worked on an 8 h day at ₹100 an hour: 2 h overtime = ₹200', () => {
    const p = { ...P, ratePerHour: 100 };
    const byKind = summarizeOvertime([day('2026-11-02', 600)], p).byKind;
    expect(byKind).toEqual({ WORKING_DAY: 120, WEEKLY_OFF: 0, HOLIDAY: 0 });
    expect(overtimePay(byKind, p.ratePerHour)).toBe(20000); // paise
  });
  it('every hour is paid the same, whatever the kind of day', () => {
    expect(overtimePay({ WORKING_DAY: 120, WEEKLY_OFF: 180, HOLIDAY: 60 }, 100)).toBe(60000);
  });
  it('per-person rate: company, custom, none', () => {
    expect(ratePerHourFor({ ratePerHour: 100 }, undefined)).toBe(100);
    expect(ratePerHourFor({ ratePerHour: 100 }, { type: 'COMPANY' })).toBe(100);
    expect(ratePerHourFor({ ratePerHour: 100 }, { type: 'CUSTOM', ratePerHour: 180 })).toBe(180);
    expect(ratePerHourFor({ ratePerHour: 100 }, { type: 'NONE', ratePerHour: 180 })).toBeNull();
  });
  it('a custom person without a rate, or a company row from before the fixed rate, falls back to the default', () => {
    expect(ratePerHourFor({ ratePerHour: 100 }, { type: 'CUSTOM' })).toBe(100);
    expect(ratePerHourFor({} as never, { type: 'COMPANY' })).toBe(D.ratePerHour);
  });
  it('old stored rules keep their multipliers', () => {
    const old = { mode: 'PAY' as const, standardMinutes: 480, multipliers: { WORKING_DAY: 1.5, WEEKLY_OFF: 2, HOLIDAY: 2.5 } };
    expect(multipliersOf(old)).toEqual(old.multipliers);
    expect(overtimePay({ WORKING_DAY: 120, WEEKLY_OFF: 180, HOLIDAY: 0 }, 125, multipliersOf(old))).toBe(112500);
    expect(multipliersOf({ mode: 'PAY', standardMinutes: 480, multiplier: 1.5 })).toEqual({ WORKING_DAY: 1.5, WEEKLY_OFF: 1.5, HOLIDAY: 1.5 });
    expect(multipliersOf(P)).toBeNull();
  });
  it('hours in words', () => {
    expect(hoursText(390)).toBe('6h 30m');
    expect(hoursText(45)).toBe('45m');
    expect(hoursText(120)).toBe('2h');
    expect(hoursText(0)).toBe('0m');
  });
});

describe('grace and blocks', () => {
  it('by the hour with 15 minutes grace: 1h15 is 1h, 1h16 is 2h, 1h is 1h, 10m is nothing', () => {
    const r = (m: number) => roundOvertime(m, 15, 60);
    expect([r(10), r(15), r(16), r(60), r(75), r(76), r(120), r(135), r(136)]).toEqual([0, 0, 60, 60, 60, 120, 120, 120, 180]);
  });
  it('grace only, by the minute: small overtime is ignored, the rest counts whole', () => {
    expect([roundOvertime(15, 20, 1), roundOvertime(20, 20, 1), roundOvertime(21, 20, 1)]).toEqual([0, 0, 21]);
    expect(roundOvertime(145, 15, 60)).toBe(180);
  });
  it('no grace and one-minute blocks change nothing', () => {
    expect(roundOvertime(113)).toBe(113);
    expect(dayOvertime(day('2026-11-02', 593), P)).toBe(113);
  });
  it('a day applies it after the standard day, on a weekly off too', () => {
    const rule = { ...P, graceMinutes: 15, stepMinutes: 60 };
    expect(dayOvertime(day('2026-11-02', 480 + 76), rule)).toBe(120);
    expect(dayOvertime(day('2026-11-02', 480 + 75), rule)).toBe(60);
    expect(dayOvertime(day('2026-11-08', 130, 'WEEKLY_OFF'), rule)).toBe(120);
  });
  it('a custom person setting goes over the company one; the other kinds do not', () => {
    const company = { ...P, graceMinutes: 15, stepMinutes: 60 };
    expect(countingFor(company, { type: 'CUSTOM', ratePerHour: 120, graceMinutes: 0, stepMinutes: 30 })).toMatchObject({ graceMinutes: 0, stepMinutes: 30 });
    expect(countingFor(company, { type: 'CUSTOM', ratePerHour: 120 })).toMatchObject({ graceMinutes: 15, stepMinutes: 60 });
    expect(countingFor(company, { type: 'COMPANY' })).toMatchObject({ graceMinutes: 15, stepMinutes: 60 });
  });
  it('a rule stored before grace has none', () => {
    expect(countingFor({ standardMinutes: 480 }, null)).toEqual({ standardMinutes: 480, graceMinutes: 0, stepMinutes: 1 });
    expect(countWords({})).toBe('');
    expect(countWords({ graceMinutes: 15, stepMinutes: 60 })).toBe(', the first 15 minutes over are ignored, counted by the hour');
  });
});

describe('carrying overtime and paying dues', () => {
  it('holds back working-day overtime first', () => {
    const r = splitCarry({ WORKING_DAY: 120, WEEKLY_OFF: 240, HOLIDAY: 0 }, 180);
    expect(r.carried).toEqual({ WORKING_DAY: 120, WEEKLY_OFF: 60, HOLIDAY: 0 });
    expect(r.paid).toEqual({ WORKING_DAY: 0, WEEKLY_OFF: 180, HOLIDAY: 0 });
    expect(splitCarry({ WORKING_DAY: 60, WEEKLY_OFF: 0, HOLIDAY: 0 }, 999).paid).toEqual({ WORKING_DAY: 0, WEEKLY_OFF: 0, HOLIDAY: 0 });
  });

  it('dues are what was carried less what was paid from them', () => {
    const left = outstandingDue([{ carry: { minutes: 120, amount: 20000 } }, { carry: { minutes: 60, amount: 9000 }, duePaid: { minutes: 60, amount: 10000 } }, {}]);
    expect(left).toEqual({ minutes: 120, amount: 19000 });
    expect(payFromDue(left, 60)).toEqual({ minutes: 60, amount: 9500 });
    expect(payFromDue(left, 500)).toEqual(left);
    expect(payFromDue(left, 0)).toEqual({ minutes: 0, amount: 0 });
  });
});
