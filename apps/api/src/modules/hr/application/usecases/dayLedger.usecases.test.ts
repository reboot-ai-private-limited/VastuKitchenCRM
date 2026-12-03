import { describe, expect, it } from 'vitest';
import { HR_POLICIES } from '../../domain/policy.registry.js';
import type {
  HrPolicyRepositoryPort,
  Regularization,
  RegularizationRepositoryPort,
  RegularizationStatus,
  StoredPolicyVersion,
} from '../../domain/ports.js';
import { DEFAULT_OVERTIME_POLICY } from '../../engine/index.js';
import { ID, world } from '../testing/fakes.js';
import { DayLedgerUseCases, RegularizationUseCases } from './dayLedger.usecases.js';
import { HrPolicyReader } from './hrSettings.usecases.js';

class FakePolicies implements HrPolicyRepositoryPort {
  rows: StoredPolicyVersion[] = [];
  async list(type: StoredPolicyVersion['type']) {
    return this.rows.filter((r) => r.type === type);
  }
  async listAll() {
    return this.rows;
  }
  async upsert(v: StoredPolicyVersion) {
    this.rows.push(v);
  }
  async remove() {
    return false;
  }
}

class FakeRegs implements RegularizationRepositoryPort {
  rows: Regularization[] = [];
  async create(r: Omit<Regularization, 'id'>) {
    const row = { ...r, id: `r${this.rows.length + 1}` };
    this.rows.push(row);
    return { ...row };
  }
  async find(id: string) {
    return this.rows.find((r) => r.id === id) ?? null;
  }
  async list(f: { userIds?: string[] | undefined; status?: RegularizationStatus | undefined }) {
    return this.rows.filter((r) => (!f.userIds || f.userIds.includes(r.userId)) && (!f.status || r.status === f.status));
  }
  async decide(id: string, status: Exclude<RegularizationStatus, 'PENDING'>, byId: string, at: Date, note: string | null) {
    const r = this.rows.find((x) => x.id === id && x.status === 'PENDING');
    if (!r) return null;
    Object.assign(r, { status, decidedById: byId, decidedAt: at, decisionNote: note });
    return { ...r };
  }
}

const ORG = { level: 'ORG' as const, ref: null };
const MONTH = '2026-11'; // 30 days; Sundays 1, 8, 15, 22, 29; Saturdays 7, 14, 21, 28

describe('dated weekly offs and holidays reach every screen', () => {
  it('a weekly-off change from a date applies from that date; a role rule still wins', async () => {
    const w = world('2026-11-30T10:00:00Z');
    w.settings.dated = [{ scope: ORG, effectiveFrom: '2026-11-14', payload: { rule: 'SUN; SAT:1,3' } }];
    w.settings.byRole = { OFFICE: 'SUN; SAT' };
    const sheet = await w.generate.execute(MONTH);
    const row = (id: string) => sheet.rows.find((r) => r.userId === id)!;
    // Sales: 25 days without Sundays, minus the 3rd Saturday (21st); the 1st (7th) is before the change.
    expect(row(ID.gps).workingDays).toBe(24);
    // Office keeps its own rule: every Saturday and Sunday off.
    expect(row(ID.bio).workingDays).toBe(21);
    expect(row(ID.gps).weeklyOff).toBe('SUN; SAT:1,3');
  });

  it('holidays are days off, for everyone or for one state', async () => {
    const w = world('2026-11-30T10:00:00Z');
    w.settings.holidayList = [
      { id: 'h1', date: '2026-11-09', name: 'Company day', states: [], optional: false },
      { id: 'h2', date: '2026-11-10', name: 'Bengal holiday', states: ['WB'], optional: false },
      { id: 'h3', date: '2026-11-12', name: 'Restricted', states: [], optional: true },
    ];
    w.settings.states.set(ID.gps, 'WB');
    const sheet = await w.generate.execute(MONTH);
    expect(sheet.rows.find((r) => r.userId === ID.gps)!.workingDays).toBe(23); // 25 − 2
    expect(sheet.rows.find((r) => r.userId === ID.gps2)!.workingDays).toBe(24); // no WB holiday
    const month = await w.myMonth.execute({ id: ID.gps, role: 'SALES' }, MONTH);
    expect(month.days.find((d) => d.date === '2026-11-10')).toMatchObject({ status: 'OFF', offDay: true, holiday: 'Bengal holiday' });
    expect(month.days.find((d) => d.date === '2026-11-12')!.holiday).toBeNull();
  });
});

describe('the day ledger', () => {
  function setup() {
    const w = world('2026-11-11T12:00:00Z');
    const policies = new FakePolicies();
    const ledger = new DayLedgerUseCases(w.directory, w.attendance, w.settings, new HrPolicyReader(policies, HR_POLICIES), w.clock);
    return { w, policies, ledger };
  }
  const punch = async (w: ReturnType<typeof world>, userId: string, date: string, inAt: string, outAt: string | null) =>
    w.attendance.setDay({
      userId,
      date,
      inAt: w.clock.at(date, inAt),
      outAt: outAt ? w.clock.at(date, outAt) : null,
      method: 'MANUAL',
      byId: ID.admin,
      note: null,
      at: new Date(),
    });

  it('defaults: any check-in is a full day; absent days are loss of pay', async () => {
    const { w, ledger } = setup();
    await punch(w, ID.gps, '2026-11-02', '11:30', '12:00');
    const l = await ledger.forPerson({ id: ID.gps, canViewAll: false }, ID.gps, MONTH);
    expect(l.days.find((d) => d.date === '2026-11-02')).toMatchObject({ status: 'PRESENT', late: true, workedMinutes: 30 });
    expect(l.days.find((d) => d.date === '2026-11-01')!.status).toBe('WEEKLY_OFF');
    expect(l.days.find((d) => d.date === '2026-11-11')!.status).toBe('FUTURE');
    // 1–10 Nov: 8 working days, 1 present → 7 absent. Every Sunday of the month is a weekly off.
    expect(l.summary).toMatchObject({ present: 1, absent: 7, lopDays: 7, weeklyOffs: 5 });
  });

  it('stricter attendance rules from HR settings', async () => {
    const { w, policies, ledger } = setup();
    policies.rows.push({
      type: 'attendance',
      scope: ORG,
      effectiveFrom: '2026-01-01',
      payload: { shiftStart: '10:00', graceMinutes: 15, fullDayHours: 8, halfDayHours: 4, lateMarksPerHalfDay: 0, missingCheckout: 'HALF' },
      note: null,
      changedById: null,
      changedAt: new Date(),
    });
    await punch(w, ID.gps, '2026-11-02', '10:00', '14:30');
    await punch(w, ID.gps, '2026-11-03', '10:00', null);
    const l = await ledger.forPerson({ id: ID.admin, canViewAll: true }, ID.gps, MONTH);
    expect(l.days.find((d) => d.date === '2026-11-02')).toMatchObject({ status: 'HALF_DAY', lop: 0.5 });
    expect(l.days.find((d) => d.date === '2026-11-03')).toMatchObject({ status: 'HALF_DAY', reason: 'No check-out: counted as a half day' });
  });

  it('only the person or someone who sees all attendance', async () => {
    const { ledger } = setup();
    await expect(ledger.forPerson({ id: ID.gps2, canViewAll: false }, ID.gps, MONTH)).rejects.toThrow();
  });

  it('everyone tracked in one table', async () => {
    const { ledger } = setup();
    const m = await ledger.forMonth(MONTH);
    expect(m.rows.map((r) => r.name)).toEqual(['Anil', 'Bimal', 'Ravi', 'Rita']);
  });
});

describe('my overtime', () => {
  it('hours from the punches, and whether the rule pays them', async () => {
    const w = world('2026-11-30T12:00:00Z');
    const policies = new FakePolicies();
    const ledger = new DayLedgerUseCases(w.directory, w.attendance, w.settings, new HrPolicyReader(policies, HR_POLICIES), w.clock);
    const punch = (date: string, a: string, b: string) =>
      w.attendance.setDay({ userId: ID.gps, date, inAt: w.clock.at(date, a), outAt: w.clock.at(date, b), method: 'MANUAL', byId: ID.admin, note: null, at: new Date() });
    await punch('2026-11-02', '09:00', '19:00'); // Monday: 10 h → 2 h over
    await punch('2026-11-08', '10:00', '14:00'); // Sunday (weekly off): 4 h
    const off = await ledger.overtimeOf({ id: ID.gps, canViewAll: false }, ID.gps, MONTH);
    expect(off).toMatchObject({ allowed: false, totalMinutes: 360, byKind: { WORKING_DAY: 120, WEEKLY_OFF: 240, HOLIDAY: 0 } });
    expect(off.ruleSummary).toContain('not paid');
    expect(off.days).toEqual([{ date: '2026-11-02', minutes: 120, kind: 'WORKING_DAY' }, { date: '2026-11-08', minutes: 240, kind: 'WEEKLY_OFF' }]);

    policies.rows.push({ type: 'overtime', scope: { level: 'ORG', ref: null }, effectiveFrom: '2026-01-01', payload: { ...DEFAULT_OVERTIME_POLICY, mode: 'PAY', multipliers: { WORKING_DAY: 1.5, WEEKLY_OFF: 2, HOLIDAY: 2 } }, note: null, changedById: null, changedAt: new Date() });
    const on = await ledger.overtimeOf({ id: ID.hr, canViewAll: true }, ID.gps, MONTH);
    expect(on).toMatchObject({ allowed: true, ruleSummary: 'Overtime is paid at 1.5× on working days, 2× on a weekly off and 2× on holidays, after 8h a day.' });
    await expect(ledger.overtimeOf({ id: ID.gps2, canViewAll: false }, ID.gps, MONTH)).rejects.toThrow();
  });
});

describe('correction requests', () => {
  function setup() {
    const w = world('2026-11-11T12:00:00Z');
    const regs = new FakeRegs();
    const audit: unknown[] = [];
    const uc = new RegularizationUseCases(
      regs,
      w.directory,
      w.attendance,
      w.setDay,
      { names: async (ids) => new Map(ids.map((i) => [i, `N-${i}`])) },
      { record: async (e) => void audit.push(e), list: async () => [] },
      w.clock,
    );
    return { w, regs, uc, audit };
  }
  const anil = { id: ID.gps2, role: 'SALES', isLead: false, canEditAll: false };
  const ravi = { id: ID.gps, role: 'SALES', isLead: false, canEditAll: false };
  const salesLead = { id: ID.gps, role: 'SALES', isLead: true, canEditAll: false };
  const officeLead = { id: ID.bio, role: 'OFFICE', isLead: true, canEditAll: false };
  const hr = { id: ID.hr, role: 'HR', isLead: false, canEditAll: true };
  const body = (w: ReturnType<typeof world>) => ({
    date: '2026-11-03',
    inAt: w.clock.at('2026-11-03', '09:30').toISOString(),
    outAt: w.clock.at('2026-11-03', '18:00').toISOString(),
    reason: 'Phone was off',
  });

  it('the lead of the same team approves; the day is set and marked corrected', async () => {
    const { w, uc, audit } = setup();
    const r = await uc.request(anil, body(w));
    expect(r).toMatchObject({ status: 'PENDING', before: { inAt: null }, canDecide: false });
    expect(await uc.list(ravi, 'inbox')).toEqual([]);
    expect(await uc.list(officeLead, 'inbox')).toEqual([]);
    expect((await uc.list(salesLead, 'inbox'))[0]!.canDecide).toBe(true);
    await expect(uc.decide(officeLead, r.id, 'APPROVE', null)).rejects.toThrow('cannot decide');

    const done = await uc.decide(salesLead, r.id, 'APPROVE', 'ok');
    expect(done).toMatchObject({ status: 'APPROVED', decidedByName: `N-${ID.gps}`, decisionNote: 'ok' });
    const day = await w.attendance.find(ID.gps2, '2026-11-03');
    // A day that did not exist is created (not "corrected"); who approved it is on the request.
    expect(day).toMatchObject({ note: 'Correction approved: Phone was off' });
    expect(audit).toHaveLength(1);
    await expect(uc.decide(hr, r.id, 'REJECT', null)).rejects.toThrow('already decided');
  });

  it('nobody decides their own, even HR', async () => {
    const { w, uc } = setup();
    const own = await uc.request({ ...hr, id: ID.bio2, role: 'OFFICE' }, body(w));
    await expect(uc.decide({ ...hr, id: ID.bio2 }, own.id, 'APPROVE', null)).rejects.toThrow('cannot decide');
  });

  it('checks the times, refuses the future and a second request for the same day; can be cancelled', async () => {
    const { w, uc } = setup();
    await expect(uc.request(anil, { ...body(w), outAt: w.clock.at('2026-11-03', '08:00').toISOString() })).rejects.toThrow('not valid');
    await expect(uc.request(anil, { ...body(w), date: '2026-11-12' })).rejects.toThrow('not happened');
    const r = await uc.request(anil, body(w));
    await expect(uc.request(anil, body(w))).rejects.toThrow('already asked');
    expect((await uc.cancel(anil, r.id)).status).toBe('CANCELLED');
    await expect(uc.cancel(ravi, r.id)).rejects.toThrow('No such');
    await uc.request(anil, body(w)); // allowed again after cancelling
  });

  it('rejecting leaves the day as it was', async () => {
    const { w, uc } = setup();
    const r = await uc.request(anil, body(w));
    expect((await uc.decide(hr, r.id, 'REJECT', 'No proof')).status).toBe('REJECTED');
    expect(await w.attendance.find(ID.gps2, '2026-11-03')).toBeNull();
  });
});
