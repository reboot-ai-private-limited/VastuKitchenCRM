import { describe, expect, it } from 'vitest';
import { HR_POLICIES } from '../../domain/policy.registry.js';
import type {
  EmployeeProfile,
  EmployeeProfileRepositoryPort,
  HrPolicyRepositoryPort,
  LeaveLedgerRepositoryPort,
  LeaveRequest,
  LeaveRequestRepositoryPort,
  LeaveRequestStatus,
  LeaveType,
  LeaveTypeRepositoryPort,
  StoredLeaveEntry,
  StoredPolicyVersion,
} from '../../domain/ports.js';
import { ID, world } from '../testing/fakes.js';
import { DayLedgerUseCases } from './dayLedger.usecases.js';
import { HrPolicyReader } from './hrSettings.usecases.js';
import { LeaveUseCases, type LeaveViewer } from './leave.usecases.js';

class FakeTypes implements LeaveTypeRepositoryPort {
  rows: LeaveType[] = [];
  async all() {
    return structuredClone(this.rows);
  }
  async create(t: Omit<LeaveType, 'id'>) {
    const r = { ...structuredClone(t), id: `lt${this.rows.length + 1}` };
    this.rows.push(r);
    return structuredClone(r);
  }
  async update(id: string, t: Omit<LeaveType, 'id'>) {
    const i = this.rows.findIndex((r) => r.id === id);
    if (i < 0) return null;
    this.rows[i] = { ...structuredClone(t), id };
    return structuredClone(this.rows[i]!);
  }
}
class FakeLedger implements LeaveLedgerRepositoryPort {
  rows: StoredLeaveEntry[] = [];
  async forUser(u: string) {
    return this.rows.filter((r) => r.userId === u).map((r) => ({ ...r }));
  }
  async forUsers(us: string[]) {
    return this.rows.filter((r) => us.includes(r.userId));
  }
  async add(es: StoredLeaveEntry[]) {
    for (const e of es)
      if (!e.key || !this.rows.some((r) => r.userId === e.userId && r.typeCode === e.typeCode && r.key === e.key)) this.rows.push({ ...e });
  }
}
class FakeRequests implements LeaveRequestRepositoryPort {
  rows: LeaveRequest[] = [];
  async create(r: Omit<LeaveRequest, 'id'>) {
    const row = { ...r, id: `lr${this.rows.length + 1}` };
    this.rows.push(row);
    return { ...row };
  }
  async find(id: string) {
    const r = this.rows.find((x) => x.id === id);
    return r ? { ...r } : null;
  }
  async list(f: { userIds?: string[] | undefined; statuses?: LeaveRequestStatus[] | undefined; overlaps?: { from: string; to: string } | undefined }) {
    return this.rows.filter(
      (r) =>
        (!f.userIds || f.userIds.includes(r.userId)) &&
        (!f.statuses || f.statuses.includes(r.status)) &&
        (!f.overlaps || (r.from <= f.overlaps.to && r.to >= f.overlaps.from)),
    );
  }
  async setStatus(id: string, from: LeaveRequestStatus[], to: LeaveRequestStatus, byId: string, at: Date, note: string | null) {
    const r = this.rows.find((x) => x.id === id && from.includes(x.status));
    if (!r) return null;
    Object.assign(r, { status: to, decidedById: byId, decidedAt: at, decisionNote: note });
    return { ...r };
  }
}
class NoPolicies implements HrPolicyRepositoryPort {
  rows: StoredPolicyVersion[] = [];
  async list(type: StoredPolicyVersion['type']) {
    return this.rows.filter((r) => r.type === type);
  }
  async listAll() {
    return this.rows;
  }
  async upsert() {}
  async remove() {
    return false;
  }
}

function setup(now = '2026-11-11T06:00:00Z') {
  const w = world(now);
  const types = new FakeTypes();
  const ledger = new FakeLedger();
  const requests = new FakeRequests();
  const profiles = new Map<string, Partial<EmployeeProfile>>([
    [ID.gps, { joiningDate: '2026-07-10', probationEndsOn: '2027-01-09', confirmedOn: null }],
    [ID.gps2, { joiningDate: '2025-01-01', probationEndsOn: '2025-06-30', confirmedOn: '2025-07-01' }],
  ]);
  const profileRepo: EmployeeProfileRepositoryPort = {
    find: async (id) => (profiles.has(id) ? ({ userId: id, ...profiles.get(id) } as EmployeeProfile) : null),
    all: async () => [], findByCode: async () => null, remove: async () => undefined,
    save: async () => {},
  };
  const policyRepo = new NoPolicies();
  const reader = new HrPolicyReader(policyRepo, HR_POLICIES);
  const uc = new LeaveUseCases(
    types,
    ledger,
    requests,
    w.directory,
    profileRepo,
    w.settings,
    reader,
    { names: async (ids) => new Map(ids.map((i) => [i, `N-${i}`])) },
    { record: async () => {}, list: async () => [] },
    w.clock,
  );
  const dayLedger = new DayLedgerUseCases(w.directory, w.attendance, w.settings, reader, w.clock, uc);
  return { w, uc, types, ledger, requests, profiles, dayLedger, policyRepo };
}

const ravi: LeaveViewer = { id: ID.gps, role: 'SALES', isLead: false, canViewAll: false, canEditAll: false };
const anil: LeaveViewer = { id: ID.gps2, role: 'SALES', isLead: false, canViewAll: false, canEditAll: false };
const salesLead: LeaveViewer = { id: ID.gps2, role: 'SALES', isLead: true, canViewAll: false, canEditAll: false };
const hr: LeaveViewer = { id: ID.hr, role: 'HR', isLead: false, canViewAll: true, canEditAll: true };
const bal = async (uc: LeaveUseCases, who: LeaveViewer, code: string) => (await uc.personLeave(who, who.id)).balances.find((b) => b.typeCode === code)!;
const ask = (typeCode: string, from: string, to = from, halfDay = false) => ({ typeCode, from, to, halfDay, reason: 'Family function' });

describe('leave types', () => {
  it('adds the usual types once; codes are unique and fixed', async () => {
    const { uc } = setup();
    expect((await uc.addPresets('admin')).map((t) => t.code)).toEqual(['CL', 'EL', 'LWP', 'SL']);
    expect(await uc.addPresets('admin')).toHaveLength(4);
    const cl = (await uc.listTypes()).find((t) => t.code === 'CL')!;
    await expect(uc.saveType('admin', null, { ...cl, name: 'Again' })).rejects.toThrow('already a leave type');
    await expect(uc.saveType('admin', cl.id, { ...cl, code: 'CX' })).rejects.toThrow('cannot change');
  });
});

describe('balances', () => {
  it('credits from the joining date, pro-rata, once', async () => {
    const { uc, ledger } = setup();
    await uc.addPresets('admin');
    const l = await uc.personLeave(ravi, ID.gps);
    const by = Object.fromEntries(l.balances.map((b) => [b.typeCode, b.balance]));
    // Joined 10 Jul: CL 12 × 6/12 = 6; SL 6 × 6/12 = 3; EL 0.5 (July, part) + 1.25 × 4 (Aug–Nov) = 5.5.
    expect(by).toMatchObject({ CL: 6, SL: 3, EL: 5.5, LWP: 0 });
    expect(l.balances.find((b) => b.typeCode === 'LWP')).toMatchObject({ tracked: false, available: null });
    expect(l.onProbationUntil).toBe('2027-01-09');
    const count = ledger.rows.length;
    await uc.personLeave(ravi, ID.gps);
    expect(ledger.rows).toHaveLength(count);
  });

  it('earns nothing without a joining date, and only the person or HR may look', async () => {
    const { uc } = setup();
    await uc.addPresets('admin');
    expect((await uc.personLeave(hr, ID.bio)).balances.every((b) => b.balance === 0)).toBe(true);
    await expect(uc.personLeave(anil, ID.gps)).rejects.toThrow();
  });

  it('year end: casual leave lapses, the new year is credited', async () => {
    const { uc } = setup('2027-01-02T06:00:00Z');
    await uc.addPresets('admin');
    const l = await uc.personLeave(ravi, ID.gps);
    expect(l.balances.find((b) => b.typeCode === 'CL')!.balance).toBe(12);
    expect(l.entries.some((e) => e.kind === 'CARRY_LAPSE' && e.days === -6 && e.typeCode === 'CL')).toBe(true);
  });

  it('HR adjusts with a reason (opening balances)', async () => {
    const { uc } = setup();
    await uc.addPresets('admin');
    const l = await uc.adjust(ID.hr, { userId: ID.gps, typeCode: 'EL', days: 10, date: '2026-11-01', note: 'Opening balance from the old register' });
    expect(l.balances.find((b) => b.typeCode === 'EL')!.balance).toBe(15.5);
    await expect(uc.adjust(ID.hr, { userId: ID.gps, typeCode: 'LWP', days: 1, date: '2026-11-01', note: 'x x x' })).rejects.toThrow('keeps a balance');
  });
});

describe('asking for leave', () => {
  it('weekly offs inside are free; pending is held against the balance', async () => {
    const { uc } = setup();
    await uc.addPresets('admin');
    // Fri 13 – Mon 16 Nov: Sunday 15 is free → 3 days.
    const q = await uc.quote(ID.gps, ask('CL', '2026-11-13', '2026-11-16'));
    expect(q).toMatchObject({ days: 3, balance: 6, availableAfter: 3, problem: null });
    const r = await uc.request(ravi, ask('CL', '2026-11-13', '2026-11-16'));
    expect(r).toMatchObject({ status: 'PENDING', days: 3, canCancel: true, canDecide: false });
    expect(await bal(uc, ravi, 'CL')).toMatchObject({ balance: 6, pending: 3, available: 3 });
    await expect(uc.request(ravi, ask('CL', '2026-11-20', '2026-11-24'))).rejects.toThrow('Not enough Casual leave: 3 days available, 4 asked');
    await expect(uc.request(ravi, ask('SL', '2026-11-16'))).rejects.toThrow('already have CL');
  });

  it('probation, half days, applicability and off days', async () => {
    const { uc } = setup();
    await uc.addPresets('admin');
    await expect(uc.request(ravi, ask('EL', '2026-11-20'))).rejects.toThrow('after probation');
    await expect(uc.request(ravi, ask('EL', '2027-02-01', '2027-02-01', true))).rejects.toThrow('half day');
    expect((await uc.quote(ID.gps, ask('CL', '2026-11-15'))).problem).toContain('weekly offs or holidays');
    expect((await uc.quote(ID.gps, ask('CL', '2026-11-20', '2026-11-20', true))).days).toBe(0.5);
  });

  it('the team lead approves; the days leave the balance and reach the day ledger', async () => {
    const { uc, dayLedger } = setup();
    await uc.addPresets('admin');
    const r = await uc.request(ravi, ask('CL', '2026-11-13', '2026-11-16'));
    expect((await uc.list(salesLead, 'inbox')).map((x) => x.canDecide)).toEqual([true]);
    await expect(uc.decide(ravi, r.id, 'APPROVE', null)).rejects.toThrow('cannot decide');
    expect((await uc.decide(salesLead, r.id, 'APPROVE', null)).status).toBe('APPROVED');
    expect(await bal(uc, ravi, 'CL')).toMatchObject({ balance: 3, pending: 0, usedThisYear: 3 });
    const days = (await dayLedger.forPerson({ id: ID.gps, canViewAll: false }, ID.gps, '2026-11')).days;
    expect(days.find((d) => d.date === '2026-11-13')).toMatchObject({ status: 'LEAVE', paid: 1, lop: 0, leaveType: 'CL' });
    expect(days.find((d) => d.date === '2026-11-15')!.status).toBe('WEEKLY_OFF');
  });

  it('leave without pay is loss of pay and needs no balance', async () => {
    const { uc, dayLedger } = setup();
    await uc.addPresets('admin');
    const r = await uc.request(ravi, ask('LWP', '2026-11-20', '2026-11-21'));
    await uc.decide(hr, r.id, 'APPROVE', null);
    const days = (await dayLedger.forPerson({ id: ID.gps, canViewAll: false }, ID.gps, '2026-11')).days;
    expect(days.find((d) => d.date === '2026-11-20')).toMatchObject({ status: 'LEAVE', paid: 0, lop: 1, reason: 'Unpaid leave (LWP)' });
  });

  it('HR adds leave for someone: approved at once, paid by the type or marked unpaid', async () => {
    const { uc, dayLedger } = setup();
    await uc.addPresets('admin');
    const grant = (typeCode: string, from: string, to = from, unpaid = false) => ({ userId: ID.gps, typeCode, from, to, halfDay: false, unpaid, reason: 'Phoned in sick' });
    await expect(uc.grant(ravi, grant('CL', '2026-11-03'))).rejects.toThrow();
    const paid = await uc.grant(hr, grant('CL', '2026-11-03'));
    expect(paid).toMatchObject({ status: 'APPROVED', byHr: true, days: 1 });
    expect(await bal(uc, ravi, 'CL')).toMatchObject({ balance: 5, usedThisYear: 1 });
    // The same casual leave marked unpaid: loss of pay, and the balance is left alone.
    const unpaid = await uc.grant(hr, grant('CL', '2026-11-04', '2026-11-04', true));
    expect(unpaid).toMatchObject({ unpaid: true, byHr: true });
    expect(await bal(uc, ravi, 'CL')).toMatchObject({ balance: 5, usedThisYear: 1 });
    const days = (await dayLedger.forPerson({ id: ID.gps, canViewAll: false }, ID.gps, '2026-11')).days;
    expect(days.find((d) => d.date === '2026-11-03')).toMatchObject({ status: 'LEAVE', paid: 1, lop: 0 });
    expect(days.find((d) => d.date === '2026-11-04')).toMatchObject({ status: 'LEAVE', paid: 0, lop: 1 });
    // Cancelling the unpaid one gives nothing back.
    await uc.cancel(hr, unpaid.id);
    expect(await bal(uc, ravi, 'CL')).toMatchObject({ balance: 5 });
    await expect(uc.grant(hr, grant('CL', '2026-11-03'))).rejects.toThrow('already have');
  });

  it('approving checks the balance again', async () => {
    const { uc } = setup();
    await uc.addPresets('admin');
    const r = await uc.request(ravi, ask('CL', '2026-11-13', '2026-11-16'));
    await uc.adjust(ID.hr, { userId: ID.gps, typeCode: 'CL', days: -5, date: '2026-11-01', note: 'Correction' });
    await expect(uc.decide(hr, r.id, 'APPROVE', null)).rejects.toThrow('Not enough');
  });

  it('cancelling: the person before it starts, HR any time; the days come back once', async () => {
    const { uc, w } = setup();
    await uc.addPresets('admin');
    const r = await uc.request(ravi, ask('CL', '2026-11-13'));
    await uc.decide(hr, r.id, 'APPROVE', null);
    expect(await bal(uc, ravi, 'CL')).toMatchObject({ balance: 5 });
    expect((await uc.cancel(ravi, r.id)).status).toBe('CANCELLED');
    expect(await bal(uc, ravi, 'CL')).toMatchObject({ balance: 6 });
    await expect(uc.cancel(ravi, r.id)).rejects.toThrow('closed');

    const started = await uc.request(ravi, ask('CL', '2026-11-12'));
    await uc.decide(hr, started.id, 'APPROVE', null);
    w.set('2026-11-13T06:00:00Z');
    await expect(uc.cancel(ravi, started.id)).rejects.toThrow('only be cancelled by HR');
    expect((await uc.cancel(hr, started.id)).status).toBe('CANCELLED');
    expect(await bal(uc, ravi, 'CL')).toMatchObject({ balance: 6 });
  });
});

describe('entitlement rules by role and person', () => {
  const rule = (scope: StoredPolicyVersion['scope'], overrides: unknown[], from = '2026-01-01'): StoredPolicyVersion => ({
    type: 'leaveEntitlement', scope, effectiveFrom: from, payload: { overrides }, note: null, changedById: null, changedAt: new Date(),
  });
  const bal2 = async (uc: LeaveUseCases, who: LeaveViewer, userId: string, code: string) => (await uc.personLeave(who, userId)).balances.find((b) => b.typeCode === code);

  it('a role gets more casual leave; the balance says where it comes from', async () => {
    const { uc, w, policyRepo } = setup();
    await uc.addPresets('admin');
    w.directory.rows.find((r) => r.id === ID.gps2)!.role = 'DESIGNER';
    policyRepo.rows.push(rule({ level: 'ROLE', ref: w.directory.rows.find((r) => r.id === ID.gps)!.role }, [{ typeCode: 'CL', accrualDays: 18 }]));
    const cl = await bal2(uc, ravi, ID.gps, 'CL');
    // Joined 10 Jul: 18 × 6/12 = 9 (the type gives 6).
    expect(cl).toMatchObject({ balance: 9, rule: { accrualDays: 18, from: 'ROLE', fromName: 'SALES' } });
    // Someone else keeps the leave type's own numbers.
    expect((await bal2(uc, hr, ID.gps2, 'CL'))!.rule).toMatchObject({ accrualDays: 12, from: 'TYPE' });
  });

  it('one person can differ from their role; their own rule wins', async () => {
    const { uc, w, policyRepo } = setup();
    await uc.addPresets('admin');
    policyRepo.rows.push(rule({ level: 'ROLE', ref: w.directory.rows.find((r) => r.id === ID.gps)!.role }, [{ typeCode: 'CL', accrualDays: 18 }]));
    policyRepo.rows.push(rule({ level: 'EMPLOYEE', ref: ID.gps }, [{ typeCode: 'CL', accrualDays: 24 }]));
    expect(await bal2(uc, ravi, ID.gps, 'CL')).toMatchObject({ balance: 12, rule: { accrualDays: 24, from: 'EMPLOYEE', fromName: 'Ravi' } });
  });

  it('tenure bonus: more days once service reaches the years', async () => {
    const { uc, profiles, policyRepo } = setup('2026-11-11T06:00:00Z');
    await uc.addPresets('admin');
    profiles.set(ID.gps, { joiningDate: '2022-12-20', probationEndsOn: '2023-06-19', confirmedOn: '2023-06-20' });
    policyRepo.rows.push(rule({ level: 'ORG', ref: null }, [{ typeCode: 'CL', tenureBonus: [{ afterYears: 3, extraDays: 2 }] }], '2020-01-01'));
    const cl = await bal2(uc, ravi, ID.gps, 'CL');
    // Earlier years lapse (nothing carries over). The 2026 credit is dated 1 Jan, when 3 years of service are done (since 20 Dec 2025): 12 + 2.
    expect(cl).toMatchObject({ balance: 14, rule: { accrualDays: 14, from: 'ORG' } });
  });

  it('not for them: hidden, cannot be asked for, and nothing new is earned', async () => {
    const { uc, policyRepo } = setup();
    await uc.addPresets('admin');
    policyRepo.rows.push(rule({ level: 'EMPLOYEE', ref: ID.gps }, [{ typeCode: 'SL', eligible: false }]));
    const l = await uc.personLeave(ravi, ID.gps);
    expect(l.balances.map((b) => b.typeCode)).toEqual(['CL', 'EL', 'LWP']);
    await expect(uc.request(ravi, ask('SL', '2026-11-20'))).rejects.toThrow('not part of your leave');
  });

  it('a rule from a later date leaves what was already earned alone', async () => {
    const { uc, policyRepo, w } = setup('2026-11-11T06:00:00Z');
    await uc.addPresets('admin');
    expect((await bal2(uc, ravi, ID.gps, 'CL'))!.balance).toBe(6); // earned for 2026 at the type's 12 a year
    w.set('2027-01-05T06:00:00Z');
    policyRepo.rows.push(rule({ level: 'ORG', ref: null }, [{ typeCode: 'CL', accrualDays: 20 }], '2027-01-01'));
    const cl = await bal2(uc, ravi, ID.gps, 'CL');
    // 2026's 6 lapse (carry-forward 0) and 2027 is credited at 20.
    expect(cl).toMatchObject({ balance: 20, rule: { accrualDays: 20 } });
  });
});

it('reverses only posted settlement leave once per revision', async () => {
  const { uc, ledger } = setup();
  for (const revision of [1, 2]) {
    await uc.recordExitPayout(ID.gps, 'run', revision, '2026-11-10', ID.hr, [{ typeCode: 'EL', days: 6 - revision }]);
    expect(ledger.rows.reduce((n, e) => n + e.days, 0)).toBe(revision - 6);
    await uc.reverseExitPayout(ID.gps, 'run', revision, ID.admin);
    await uc.reverseExitPayout(ID.gps, 'run', revision, ID.admin);
    expect(ledger.rows.reduce((n, e) => n + e.days, 0)).toBe(0);
  }
  expect(ledger.rows).toHaveLength(4);
});
