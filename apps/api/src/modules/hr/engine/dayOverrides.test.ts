import { describe, expect, it } from 'vitest';
import type { LedgerDay } from './attendance.js';
import { applyDayOverrides } from './dayOverrides.js';

const POLICY = { standardMinutes: 480 };
const day = (date: string, over: Partial<LedgerDay> = {}): LedgerDay => ({
  date, status: 'PRESENT', paid: 1, lop: 0, working: true, late: false, leftEarly: false, inTime: '10:00', outTime: '20:00', workedMinutes: 600, onOffDay: false, holiday: null, leaveType: null, reason: 'Worked', ...over,
});
const absent = (date: string) => day(date, { status: 'ABSENT', paid: 0, lop: 1, inTime: null, outTime: null, workedMinutes: null, reason: 'No check-in' });
const sunday = (date: string) => day(date, { status: 'WEEKLY_OFF', working: false, inTime: null, outTime: null, workedMinutes: null, reason: 'Weekly off' });

describe('day overrides over the ledger', () => {
  it('leaves days without an edit as the ledger has them, with their overtime from the hours', () => {
    const [d] = applyDayOverrides([day('2026-11-02')], [], POLICY);
    expect(d).toMatchObject({ edited: false, overtimeMinutes: 120, hoursOvertime: 120, kind: 'WORKING_DAY', original: null });
  });

  it('absent to present with times: paid, no loss of pay, overtime from the new hours', () => {
    const [d] = applyDayOverrides([absent('2026-11-03')], [{ date: '2026-11-03', status: 'PRESENT', inTime: '09:00', outTime: '19:30' }], POLICY);
    expect(d).toMatchObject({ status: 'PRESENT', paid: 1, lop: 0, workedMinutes: 630, overtimeMinutes: 150, edited: true, original: { status: 'ABSENT', overtimeMinutes: 0 } });
  });

  it('present to absent: a day of loss of pay and no overtime', () => {
    const [d] = applyDayOverrides([day('2026-11-02')], [{ date: '2026-11-02', status: 'ABSENT', note: 'Left without telling' }], POLICY);
    expect(d).toMatchObject({ status: 'ABSENT', paid: 0, lop: 1, overtimeMinutes: 0, note: 'Left without telling' });
  });

  it('half day costs half a day', () => {
    const [d] = applyDayOverrides([day('2026-11-02')], [{ date: '2026-11-02', status: 'HALF_DAY' }], POLICY);
    expect(d).toMatchObject({ paid: 0.5, lop: 0.5 });
  });

  it('a weekly off worked: every hour is overtime; a typed overtime figure wins and is marked set', () => {
    const [worked, typed] = applyDayOverrides(
      [sunday('2026-11-08'), sunday('2026-11-15')],
      [{ date: '2026-11-08', status: 'PRESENT', inTime: '10:00', outTime: '14:00' }, { date: '2026-11-15', overtimeMinutes: 90 }],
      POLICY,
    );
    expect(worked).toMatchObject({ working: false, kind: 'WEEKLY_OFF', overtimeMinutes: 240, otSet: false });
    expect(typed).toMatchObject({ status: 'WEEKLY_OFF', overtimeMinutes: 90, hoursOvertime: 0, otSet: true });
  });

  it('clearing the check-out takes the worked hours away; an overnight shift runs to the next morning', () => {
    const [cleared, night] = applyDayOverrides([day('2026-11-02'), day('2026-11-03')], [{ date: '2026-11-02', outTime: null }, { date: '2026-11-03', inTime: '22:00', outTime: '06:00' }], POLICY);
    expect(cleared).toMatchObject({ workedMinutes: null, overtimeMinutes: 0 });
    expect(night).toMatchObject({ workedMinutes: 480, overtimeMinutes: 0 });
  });

  it('a working day set as a holiday is paid and not a working day any more', () => {
    const [d] = applyDayOverrides([day('2026-11-04', { workedMinutes: null, inTime: null, outTime: null })], [{ date: '2026-11-04', status: 'HOLIDAY' }], POLICY);
    expect(d).toMatchObject({ status: 'HOLIDAY', working: false, paid: 1, lop: 0 });
  });
});
