import { describe, expect, it } from 'vitest';
import type { PayslipDayRowDto } from '@vastu/contracts';
import { overtimeFromHours, spanMinutes, toOverrides, totalsOf, viewRow } from './hr-day-table';

const row = (date: string, over: Partial<PayslipDayRowDto> = {}): PayslipDayRowDto => ({
  date, status: 'PRESENT', inTime: '10:00', outTime: '20:00', workedMinutes: 600, overtimeMinutes: 120, overtimeSet: false, paid: 1, lop: 0, working: true, reason: '', edited: false, note: null, original: null, ...over,
});
const absent = (date: string) => row(date, { status: 'ABSENT', inTime: null, outTime: null, workedMinutes: null, overtimeMinutes: 0, paid: 0, lop: 1 });
const RULE = { allowed: true, ratePerHour: 10000, multiplier: 1 };

describe('day table', () => {
  it('worked time from in and out, an out before the in being the next morning', () => {
    expect(spanMinutes('09:00', '19:30')).toBe(630);
    expect(spanMinutes('22:00', '06:00')).toBe(480);
    expect(spanMinutes('09:00', null)).toBeNull();
  });

  it('overtime from hours: beyond the standard day on a working day, all of a day off', () => {
    expect(overtimeFromHours({ status: 'PRESENT', working: true }, 600, 480)).toBe(120);
    expect(overtimeFromHours({ status: 'PRESENT', working: false }, 240, 480)).toBe(240);
    expect(overtimeFromHours({ status: 'ABSENT', working: true }, 600, 480)).toBe(0);
  });

  it('absent to present with times: paid, no loss of pay, overtime follows the new hours', () => {
    const v = viewRow(absent('2026-11-09'), { status: 'PRESENT', inTime: '09:00', outTime: '19:00' }, 480);
    expect(v).toMatchObject({ status: 'PRESENT', paid: 1, lop: 0, workedMinutes: 600, overtimeMinutes: 120, edited: true, original: { status: 'ABSENT' } });
  });

  it('totals recalculate: paid days, loss of pay, overtime hours and pay', () => {
    const rows = [row('2026-11-02'), row('2026-11-03'), absent('2026-11-04')];
    expect(totalsOf(rows, RULE)).toEqual({ paidDays: 2, lopDays: 1, overtimeMinutes: 240, overtimePay: 2 * 10000 * 2 });
    const edited = [viewRow(rows[0]!, { status: 'ABSENT' }, 480), rows[1]!, viewRow(rows[2]!, { status: 'HALF_DAY' }, 480)];
    expect(totalsOf(edited, RULE)).toMatchObject({ paidDays: 1.5, lopDays: 1.5, overtimeMinutes: 120 });
  });

  it('typed overtime is paid even when the company rule is off; computed overtime is not', () => {
    const off = { ...RULE, allowed: false };
    expect(totalsOf([row('2026-11-02')], off).overtimePay).toBe(0);
    expect(totalsOf([viewRow(row('2026-11-02'), { overtimeMinutes: 60 }, 480)], off)).toMatchObject({ overtimeMinutes: 60, overtimePay: 10000 });
  });

  it('builds the whole list to save: earlier edits stay, a reset drops, untouched rows are left out', () => {
    const already = row('2026-11-05', { status: 'ABSENT', paid: 0, lop: 1, edited: true, note: 'Sick', original: { status: 'PRESENT', inTime: '10:00', outTime: '20:00', overtimeMinutes: 120 }, overtimeMinutes: 0 });
    const rows = [row('2026-11-02'), absent('2026-11-03'), already, row('2026-11-06', { edited: true, status: 'HALF_DAY', paid: 0.5, lop: 0.5, original: { status: 'PRESENT', inTime: '10:00', outTime: '20:00', overtimeMinutes: 120 } })];
    const out = toOverrides(rows, { '2026-11-03': { status: 'PRESENT', inTime: '10:00', outTime: '18:00' }, '2026-11-06': 'RESET' }, 480);
    expect(out).toEqual([
      { date: '2026-11-03', status: 'PRESENT', inTime: '10:00', outTime: '18:00' },
      { date: '2026-11-05', status: 'ABSENT', note: 'Sick' },
    ]);
  });

  it('a typed overtime figure is sent, and survives a later save', () => {
    const out = toOverrides([row('2026-11-02')], { '2026-11-02': { overtimeMinutes: 45 } }, 480);
    expect(out).toEqual([{ date: '2026-11-02', overtimeMinutes: 45 }]);
    const saved = row('2026-11-02', { edited: true, overtimeMinutes: 45, overtimeSet: true, original: { status: 'PRESENT', inTime: '10:00', outTime: '20:00', overtimeMinutes: 120 } });
    expect(toOverrides([saved], {}, 480)).toEqual(out);
  });
});
