import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AttendanceDayDto, LedgerDayDto, PermissionRow } from '@vastu/contracts';
import {
  clockToInstant,
  correctionProblem,
  formatDays,
  formatMinutes,
  formatPaise,
  hrAccess,
  instantToClock,
  ledgerNotes,
  mergeLedger,
} from './hr-helpers';

const punch = (date: string, over: Partial<AttendanceDayDto> = {}): AttendanceDayDto => ({
  date,
  status: 'ABSENT',
  offDay: false,
  holiday: null,
  inAt: null,
  outAt: null,
  method: null,
  inLocation: null,
  outLocation: null,
  missingOut: false,
  corrected: false,
  note: null,
  ...over,
});

const ledger = (date: string, over: Partial<LedgerDayDto> = {}): LedgerDayDto => ({
  date,
  status: 'PRESENT',
  paid: 1,
  lop: 0,
  working: true,
  late: false,
  leftEarly: false,
  workedMinutes: null,
  onOffDay: false,
  holiday: null,
  leaveType: null,
  reason: '',
  ...over,
});

const row = (over: Partial<PermissionRow>): PermissionRow =>
  ({
    leave: { level: 'VIEW', scope: 'OWN' },
    attendance: { level: 'VIEW', scope: 'OWN' },
    ...over,
  }) as PermissionRow;

describe('hrAccess', () => {
  it('gives an Admin everything and a customer nothing', () => {
    assert.deepEqual(hrAccess({ role: 'ADMIN', isLead: false }, undefined), {
      leave: true,
      payslips: true,
      approvals: true,
    });
    assert.equal(hrAccess({ role: 'CUSTOMER', isLead: false }, undefined).payslips, false);
  });

  it('lets a team lead or "edit all" approve, and hides leave without the section', () => {
    assert.equal(hrAccess({ role: 'SALES', isLead: false }, row({})).approvals, false);
    assert.equal(hrAccess({ role: 'SALES', isLead: true }, row({})).approvals, true);
    assert.equal(
      hrAccess({ role: 'HR', isLead: false }, row({ leave: { level: 'EDIT', scope: 'ALL' } })).approvals,
      true,
    );
    assert.equal(
      hrAccess({ role: 'SALES', isLead: false }, row({ leave: { level: 'NONE', scope: 'OWN' } })).leave,
      false,
    );
  });
});

describe('mergeLedger', () => {
  it('takes the status from the ledger and keeps the punch times', () => {
    const [d] = mergeLedger(
      [punch('2026-12-01', { status: 'PRESENT', inAt: '2026-12-01T04:00:00Z' })],
      [ledger('2026-12-01', { status: 'HALF_DAY', paid: 0.5, lop: 0.5 })],
    );
    assert.equal(d?.dayStatus, 'HALF_DAY');
    assert.equal(d?.inAt, '2026-12-01T04:00:00Z');
  });

  it('falls back to the punches (and holiday name) without a ledger', () => {
    const days = mergeLedger(
      [punch('2026-12-06', { status: 'OFF' }), punch('2026-12-25', { holiday: 'Christmas' })],
      undefined,
    );
    assert.deepEqual(
      days.map((d) => d.dayStatus),
      ['WEEKLY_OFF', 'HOLIDAY'],
    );
  });
});

describe('formatting', () => {
  it('formats days in halves', () => {
    assert.equal(formatDays(1), '1 day');
    assert.equal(formatDays(0.5), '½ day');
    assert.equal(formatDays(2.5), '2½ days');
    assert.equal(formatDays(0), '0 days');
  });

  it('formats minutes and paise', () => {
    assert.equal(formatMinutes(450), '7h 30m');
    assert.equal(formatMinutes(45), '45m');
    assert.equal(formatPaise(1234567), '₹12,346');
  });

  it('lists what matters about a day', () => {
    assert.deepEqual(
      ledgerNotes(ledger('2026-12-02', { late: true, leftEarly: true, workedMinutes: 420, lop: 0.5 })),
      ['Late', 'Left early', 'Worked 7h', 'Unpaid ½ day'],
    );
  });
});

describe('correction requests', () => {
  const base = { date: '2026-12-04', today: '2026-12-05', inAt: '09:30', outAt: '18:30', reason: 'Forgot to punch' };

  it('accepts a valid request and rejects bad ones', () => {
    assert.equal(correctionProblem(base), null);
    assert.match(correctionProblem({ ...base, date: '2026-12-06' }) ?? '', /passed/);
    assert.match(correctionProblem({ ...base, inAt: '9:30' }) ?? '', /in-time/);
    assert.match(correctionProblem({ ...base, outAt: '08:00' }) ?? '', /after/);
    assert.match(correctionProblem({ ...base, reason: 'no' }) ?? '', /reason/);
  });

  it('round-trips IST clock times', () => {
    const iso = clockToInstant('2026-12-04', '09:30');
    assert.equal(iso, '2026-12-04T09:30:00+05:30');
    assert.equal(instantToClock(iso), '09:30');
  });
});
