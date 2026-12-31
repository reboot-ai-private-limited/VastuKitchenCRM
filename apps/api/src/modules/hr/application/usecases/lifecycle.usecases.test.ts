import { describe, expect, it, vi } from 'vitest';
import { HR_POLICIES } from '../../domain/policy.registry.js';
import type { EmployeeProfile, HrPolicyRepositoryPort, LifecycleEvent } from '../../domain/ports.js';
import { ID, world } from '../testing/fakes.js';
import { HrPolicyReader } from './hrSettings.usecases.js';
import { LifecycleUseCases, SettlementCompletion } from './lifecycle.usecases.js';

const NoPolicies: HrPolicyRepositoryPort = { list: async () => [], listAll: async () => [], upsert: async () => {}, remove: async () => false };
const base = (userId: string, over: Partial<EmployeeProfile> = {}): EmployeeProfile => ({
  userId, employeeCode: null, joiningDate: '2026-06-01', probationEndsOn: '2026-11-30', confirmedOn: null, contractEndsOn: null, workState: null, gender: null, dateOfBirth: null,
  pan: null, uan: null, esiNumber: null, bankAccountName: null, bankAccountNumber: null, bankIfsc: null, alternateMobile: null, emergencyName: null, emergencyMobile: null, email: null, presentAddress: null, presentAddressParts: null, addressSame: false, permanentAddressParts: null, permanentAddress: null, qualification: null, course: null, passingYear: null, skills: null, previousJobs: [], previousEmployer: null, previousRole: null, experienceYears: null, reportingManagerId: null, departmentId: null, pfMember: null, overtime: { type: 'COMPANY' }, status: 'ACTIVE', resignedOn: null, lastWorkingDay: null, exitReason: null,
  noticeWaived: false, updatedById: null, updatedAt: null, ...over,
});

function setup(settlement: string | null = null) {
  const w = world('2026-11-20T06:00:00Z');
  const profiles = new Map<string, EmployeeProfile>([
    [ID.gps, base(ID.gps)],
    [ID.gps2, base(ID.gps2, { probationEndsOn: '2026-11-10' })],
    [ID.bio, base(ID.bio, { confirmedOn: '2026-09-01', contractEndsOn: '2026-12-10' })],
    [ID.bio2, base(ID.bio2, { confirmedOn: '2026-09-01' })],
  ]);
  const repo = {
    dueNotices: async () => [...profiles.values()].filter((p) => p.status === 'NOTICE').map((p) => ({ userId: p.userId, lastWorkingDay: p.lastWorkingDay! })),
    markExited: async (userId: string, day: string) => {
      const p = profiles.get(userId);
      if (p?.status !== 'NOTICE' || p.lastWorkingDay !== day) return false;
      profiles.set(userId, { ...p, status: 'EXITED' });
      return true;
    },
    find: async (id: string) => structuredClone(profiles.get(id) ?? null),
    all: async () => [...profiles.values()],
    findByCode: async () => null,
    remove: async () => undefined,
    save: async (p: EmployeeProfile) => void profiles.set(p.userId, structuredClone(p)),
  };
  const events: LifecycleEvent[] = [];
  const eventRepo = { add: async (e: LifecycleEvent) => void events.push(e), forUser: async (u: string) => events.filter((e) => e.userId === u) };
  const emit = vi.fn();
  const uc = new LifecycleUseCases(
    repo,
    eventRepo,
    w.directory,
    new HrPolicyReader(NoPolicies, HR_POLICIES),
    { names: async (ids) => new Map(ids.map((i) => [i, `N-${i}`])) },
    { record: async () => {}, list: async () => [] },
    w.clock,
    { settlementOf: async () => settlement, settledEmployees: async () => new Set() },
    { list: async () => [
      { id: 'a', name: 'Sales', active: true, roles: [] },
      { id: 'b', name: 'Design', active: true, roles: [] },
      { id: 'c', name: 'Archived', active: false, roles: [] },
    ] },
    { emit },
  );
  return { w, uc, emit, profiles, events, repo, eventRepo };
}

describe('department transfers', () => {
  const move = { fromDepartmentId: 'a', departmentId: 'b', date: '2026-11-20', reason: 'New assignment' };
  it('records the move and manager while retaining other profile fields', async () => {
    const { uc, emit, profiles } = setup();
    const before = base(ID.gps, { departmentId: 'a' });
    profiles.set(ID.gps, before);
    const result = await uc.transfer(ID.hr, ID.gps, { ...move, reportingManagerId: ID.bio });
    expect(emit).toHaveBeenCalledWith('employee.departmentChanged', {
      userId: ID.gps, before: 'a', after: 'b',
    });
    expect(profiles.get(ID.gps)).toEqual({ ...before, departmentId: 'b', reportingManagerId: ID.bio, updatedById: ID.hr, updatedAt: expect.any(Date) });
    expect(result.events[0]).toMatchObject({ type: 'DEPARTMENT_TRANSFERRED', date: move.date, byName: `N-${ID.hr}`, note: expect.stringContaining('Sales → Design') });
    await expect(uc.transfer(ID.hr, ID.gps, move)).rejects.toThrow('Refresh');
    await expect(uc.transfer(ID.hr, ID.gps, { ...move, fromDepartmentId: 'b', departmentId: 'a', date: '2026-11-19' })).rejects.toThrow('last transfer');
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid transfers before writing', async () => {
    const { uc, profiles, events } = setup();
    profiles.set(ID.gps, base(ID.gps, { departmentId: 'a' }));
    for (const patch of [{ departmentId: 'a' }, { departmentId: 'c' }, { date: '2026-11-21' }, { date: '2026-01-01' }, { reportingManagerId: ID.gps }]) {
      await expect(uc.transfer(ID.hr, ID.gps, { ...move, ...patch })).rejects.toThrow();
    }
    expect(events).toHaveLength(0);
    expect(profiles.get(ID.gps)?.departmentId).toBe('a');
  });
});

describe('probation', () => {
  it('confirm once; extend only forward', async () => {
    const { uc, events } = setup();
    expect((await uc.person(ID.gps)).noticeDays).toBe(30); // one notice period for everybody
    await expect(uc.extend('hr', ID.gps, '2026-11-15', 'Needs more time')).rejects.toThrow('after 2026-11-30');
    expect((await uc.extend('hr', ID.gps, '2027-02-28', 'Needs more time')).probationEndsOn).toBe('2027-02-28');
    const c = await uc.confirm('hr', ID.gps, '2026-12-01', null);
    expect(c).toMatchObject({ confirmedOn: '2026-12-01', noticeDays: 30 });
    expect(c.events.map((e) => e.type)).toEqual(['PROBATION_CONFIRMED', 'PROBATION_EXTENDED']);
    await expect(uc.confirm('hr', ID.gps, '2026-12-01', null)).rejects.toThrow('Already confirmed');
    await expect(uc.extend('hr', ID.gps, '2027-03-31', 'x x x')).rejects.toThrow('no probation');
    expect(events).toHaveLength(2);
  });
});

describe('exit', () => {
  it('derives a legacy cutoff without saving and invalidates through withdrawal', async () => {
    const { uc, profiles, w } = setup();
    profiles.set(ID.bio2, base(ID.bio2, { status: 'NOTICE', lastWorkingDay: '2026-11-17' }));
    expect((await uc.person(ID.bio2)).loginDisabledAt).toBe('2026-11-17T18:30:00.000Z');
    expect(profiles.get(ID.bio2)?.loginDisabledAt).toBeUndefined();
    await uc.cancelExit('hr', ID.bio2, 'Staying');
    expect(profiles.get(ID.bio2)?.sessionsInvalidBefore).toEqual(w.clock.now());
  });

  it('invalidates sessions issued between a backdated last day and actual suspension', async () => {
    const { uc, profiles, w } = setup();
    await uc.startExit('hr', ID.bio2, {
      resignedOn: '2026-11-10', lastWorkingDay: '2026-11-12', reason: 'Leaving', noticeWaived: false,
    });
    await uc.cancelExit('hr', ID.bio2, 'Staying');
    const boundary = profiles.get(ID.bio2)?.sessionsInvalidBefore;
    expect(boundary).toEqual(w.clock.now());
    expect(boundary?.getTime()).toBeGreaterThan(Date.parse('2026-11-19T12:00:00Z'));
  });

  it('preserves a later invalidation boundary when withdrawing a backdated exit', async () => {
    const { uc, profiles } = setup();
    const previous = new Date('2026-11-20T06:00:01Z');
    profiles.set(ID.bio2, base(ID.bio2, { sessionsInvalidBefore: previous }));
    await uc.startExit('hr', ID.bio2, {
      resignedOn: '2026-11-10', lastWorkingDay: '2026-11-12', reason: 'Leaving', noticeWaived: false,
    });
    await uc.cancelExit('hr', ID.bio2, 'Staying');
    expect(profiles.get(ID.bio2)?.sessionsInvalidBefore).toEqual(previous);
  });

  it('cuts access immediately without settling, and withdrawal requires fresh sessions', async () => {
    const { uc, profiles, w } = setup();
    const exit = await uc.startExit('hr', ID.bio2, {
      resignedOn: '2026-11-15', lastWorkingDay: '2026-12-14', reason: 'Leaving', noticeWaived: false, disableImmediately: true,
    });
    expect(exit).toMatchObject({ status: 'NOTICE', loginDisabledAt: w.clock.now().toISOString(), settlementRunId: null });
    await uc.cancelExit('hr', ID.bio2, 'Staying');
    expect(profiles.get(ID.bio2)).toMatchObject({ loginDisabledAt: null, sessionsInvalidBefore: w.clock.now() });
  });

  it('start, and withdraw before a settlement', async () => {
    const { uc } = setup();
    const e = await uc.startExit('hr', ID.bio2, { resignedOn: '2026-11-15', lastWorkingDay: '2026-12-14', reason: 'Moving to Kolkata', noticeWaived: false });
    expect(e).toMatchObject({ loginDisabledAt: '2026-12-14T18:30:00.000Z', status: 'NOTICE', lastWorkingDay: '2026-12-14', exitReason: 'Moving to Kolkata' });
    expect((await uc.cancelExit('hr', ID.bio2, 'Stays after all')).status).toBe('ACTIVE');
    await expect(uc.cancelExit('hr', ID.bio2, 'again')).rejects.toThrow('not serving notice');
  });

  it('no withdrawing once a settlement is started', async () => {
    const { uc, profiles } = setup('run1');
    profiles.set(ID.bio2, base(ID.bio2, { status: 'NOTICE', lastWorkingDay: '2026-11-30', resignedOn: '2026-11-01' }));
    await expect(uc.cancelExit('hr', ID.bio2, 'Stays')).rejects.toThrow('settlement is already started');
  });

  it('exits only past notices once and keeps settlement reminders', async () => {
    const { w, uc, repo, eventRepo, profiles, events } = setup();
    for (const [userId, day] of [[ID.gps, '2026-11-19'], [ID.bio, '2026-11-20']] as const) {
      profiles.set(userId, base(userId, { status: 'NOTICE', resignedOn: '2026-11-01', lastWorkingDay: day }));
    }
    const disabled: string[] = [];
    const job = new SettlementCompletion(repo, eventRepo, { setActive: async (id) => void disabled.push(id) }, async () => {}, w.clock);
    await job.processDue();
    await job.processDue();
    expect(disabled).toEqual([ID.gps]);
    expect(events).toHaveLength(1);
    expect(profiles.get(ID.bio)?.status).toBe('NOTICE');
    expect((await uc.alerts()).some((a) => a.userId === ID.gps && a.kind === 'SETTLEMENT_DUE')).toBe(true);
  });

  it('settlement completion: leave payout, exited, login off', async () => {
    const { w, repo, eventRepo, profiles, events } = setup();
    const access: Array<[string, boolean]> = [];
    profiles.set(ID.gps, base(ID.gps, { status: 'NOTICE', lastWorkingDay: '2026-11-20' }));
    const payouts: unknown[] = [];
    await new SettlementCompletion(repo, eventRepo, { setActive: async (u, a) => void access.push([u, a]) }, async (...a) => void payouts.push(a), w.clock).completed({
      userId: ID.gps,
      runId: 'run9', revision: 1,
      lastWorkingDay: '2026-11-20',
      actorId: 'hr',
      encashed: [{ typeCode: 'EL', days: 4 }],
    });
    expect(profiles.get(ID.gps)!.status).toBe('EXITED');
    expect(access).toEqual([[ID.gps, false]]);
    expect(payouts).toEqual([[ID.gps, 'run9', 1, '2026-11-20', 'hr', [{ typeCode: 'EL', days: 4 }]]]);
    expect(events.at(-1)).toMatchObject({ type: 'EXITED', date: '2026-11-20' });
  });
});

describe('alerts', () => {
  it('probation ending or overdue, contract ending, leaving and settlement due', async () => {
    const { uc, profiles } = setup();
    profiles.set(ID.bio2, base(ID.bio2, { confirmedOn: '2026-01-01', status: 'NOTICE', lastWorkingDay: '2026-11-18', resignedOn: '2026-10-20' }));
    const a = await uc.alerts();
    expect(a.map((x) => [x.name, x.kind, x.daysLeft])).toEqual([
      ['Anil', 'PROBATION_OVERDUE', -10],
      ['Bimal', 'SETTLEMENT_DUE', -2],
      ['Ravi', 'PROBATION_ENDING', 10],
      ['Rita', 'CONTRACT_ENDING', 20],
    ]);
  });
});

it('merges designation history into the job timeline with the actor and business date', async () => {
  const { uc, w, events } = setup();
  Object.assign(w.directory, { designationHistory: async () => [
    { before: 'Sales', after: 'Sales Manager', byId: ID.hr, at: new Date('2026-11-19T21:00:00Z') },
  ] });
  events.push({ userId: ID.gps, type: 'PROBATION_EXTENDED', date: '2026-11-19', at: new Date('2026-11-19T09:00:00Z'), byId: ID.hr, note: null });
  const result = await uc.person(ID.gps);
  expect(result.events).toHaveLength(2);
  expect(result.events[0]).toMatchObject({
    type: 'DESIGNATION_CHANGED', date: '2026-11-20', note: 'Sales → Sales Manager', byName: 'N-' + ID.hr,
  });
});

it('shows reopen and close events with the responsible Admin, newest first', async () => {
  const { uc, w } = setup();
  Object.assign(w.directory, { detailsHistory: async () => [
    { open: true, byId: 'admin', at: new Date('2026-11-19T08:00:00Z') },
    { open: false, byId: 'admin', at: new Date('2026-11-19T09:00:00Z') },
  ] });
  const result = await uc.person(ID.gps);
  expect(result.events.map((event) => event.type)).toEqual(['DETAILS_CLOSED', 'DETAILS_REOPENED']);
  expect(result.events[0]?.byName).toBe('N-admin');
});
