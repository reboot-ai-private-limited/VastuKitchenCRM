import { describe, expect, it, vi } from 'vitest';
import { PROBATION_BASE_DATE, type HrPolicyType } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { HR_POLICIES } from '../../domain/policy.registry.js';
import { resolvePolicy, type PolicyVersion } from '../../engine/index.js';
import type {
  EmployeeProfile,
  EmployeeProfileRepositoryPort,
  HrAuditEntry,
  HrAuditPort,
  HrPolicyRepositoryPort,
  PeopleNamesPort,
  StaffDirectoryPort,
  StaffRecord,
  StoredPolicyVersion,
} from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';
import {
  DeleteHrPolicyVersionUseCase,
  EmployeeProfileUseCases,
  HrPolicyReader,
  ListHrPoliciesUseCase,
  PolicyInsightUseCases,
  probationEndFrom,
  ResetHrPolicyUseCase,
  SaveHrPolicyUseCase,
} from './hrSettings.usecases.js';

class FakePolicies implements HrPolicyRepositoryPort {
  rows: StoredPolicyVersion[] = [];
  private same = (a: StoredPolicyVersion, type: string, scope: StoredPolicyVersion['scope'], from: string) =>
    a.type === type && a.scope.level === scope.level && a.scope.ref === scope.ref && a.effectiveFrom === from;
  async list(type: HrPolicyType) {
    return structuredClone(this.rows.filter((r) => r.type === type));
  }
  async listAll() {
    return structuredClone(this.rows);
  }
  async upsert(v: StoredPolicyVersion) {
    this.rows = this.rows.filter((r) => !this.same(r, v.type, v.scope, v.effectiveFrom));
    this.rows.push(structuredClone(v));
  }
  async remove(type: HrPolicyType, scope: StoredPolicyVersion['scope'], from: string) {
    const n = this.rows.length;
    this.rows = this.rows.filter((r) => !this.same(r, type, scope, from));
    return this.rows.length < n;
  }
}

class FakeAudit implements HrAuditPort {
  rows: HrAuditEntry[] = [];
  async record(e: Omit<HrAuditEntry, 'id'>) {
    this.rows.push({ ...e, id: String(this.rows.length + 1) });
  }
  async list() {
    return [...this.rows].reverse();
  }
}

class FakeProfiles implements EmployeeProfileRepositoryPort {
  rows = new Map<string, EmployeeProfile>();
  async find(userId: string) {
    return structuredClone(this.rows.get(userId) ?? null);
  }
  async all() {
    return [...this.rows.values()];
  }
  async findByCode(code: string) {
    return [...this.rows.values()].find((p) => p.employeeCode === code) ?? null;
  }
  async save(p: EmployeeProfile) {
    this.rows.set(p.userId, structuredClone(p));
  }
  async remove(userId: string) {
    this.rows.delete(userId);
  }
}

const people: PeopleNamesPort = { names: async (ids) => new Map(ids.map((id) => [id, `Name ${id}`])) };
const clock = (today: string): BusinessClock => ({
  now: () => new Date(`${today}T06:30:00Z`),
  dateOf: () => today,
  at: () => new Date(),
});

function setup(today = '2026-12-01', locked: string[] = []) {
  const repo = new FakePolicies();
  const audit = new FakeAudit();
  const c = clock(today);
  const list = new ListHrPoliciesUseCase(repo, people, HR_POLICIES, c);
  const save = new SaveHrPolicyUseCase(repo, audit, HR_POLICIES, c, list, { isLocked: async (m) => locked.includes(m) });
  return {
    repo,
    audit,
    list,
    save,
    reset: new ResetHrPolicyUseCase(save, HR_POLICIES, c),
    del: new DeleteHrPolicyVersionUseCase(repo, audit, c, list),
  };
}

const ORG = { level: 'ORG' as const, ref: null };
const statutory = structuredClone(HR_POLICIES['statutory.in'].default);

describe('HR policies', () => {
  it('lists every type at its default before anything is saved', async () => {
    const { list } = setup();
    const all = await list.execute();
    expect(all.map((p) => p.type)).toEqual(['statutory.in', 'probation', 'payCycle', 'weeklyOff', 'attendance', 'leaveYear', 'incomeTax', 'leaveEntitlement', 'overtime']);
    expect(all.every((p) => p.isDefault && p.currentVersion === null && p.versions.length === 0)).toBe(true);
  });

  it('applies a change from its date, keeps who made it, and audits it', async () => {
    const { save, list, audit } = setup('2026-12-01');
    const next = { ...statutory, esi: { ...statutory.esi, wageCeiling: 25000 } };
    const future = await save.execute('u1', 'statutory.in', { effectiveFrom: '2027-01-01', payload: next, scope: ORG, note: null });
    expect(future.isDefault).toBe(true); // not in force yet
    expect(future.versions).toHaveLength(1);

    await save.execute('u1', 'statutory.in', { effectiveFrom: '2026-11-01', payload: next, scope: ORG, note: 'notified' });
    const [p] = await list.execute('statutory.in');
    expect(p!.isDefault).toBe(false);
    expect((p!.current as typeof statutory).esi.wageCeiling).toBe(25000);
    expect(p!.currentVersion!.changedByName).toBe('Name u1');
    expect(audit.rows.map((r) => [r.entity, r.action, r.entityId])).toEqual([
      ['policy:statutory.in', 'SET', 'ORG@2027-01-01'],
      ['policy:statutory.in', 'SET', 'ORG@2026-11-01'],
    ]);
  });

  it('rejects invalid payloads with the path and the extra rules', async () => {
    const { save } = setup();
    await expect(
      save.execute('u1', 'probation', { effectiveFrom: '2026-12-01', payload: { months: -1 }, scope: ORG, note: null }),
    ).rejects.toBeInstanceOf(AppError);
    const badSlabs = structuredClone(statutory);
    badSlabs.pt['DEFAULT']!.slabs[1]!.from = 16000;
    await expect(
      save.execute('u1', 'statutory.in', { effectiveFrom: '2026-12-01', payload: badSlabs, scope: ORG, note: null }),
    ).rejects.toThrow('must start at ₹15000');
  });

  it('resets to the default from today without touching earlier versions', async () => {
    const { save, reset } = setup('2026-12-01');
    await save.execute('u1', 'payCycle', {
      effectiveFrom: '2026-06-01',
      payload: { prorationBasis: 'FIXED_30', payDay: 1 },
      scope: ORG,
      note: null,
    });
    const p = await reset.execute('u2', 'payCycle');
    expect(p.isDefault).toBe(true);
    expect(p.versions.map((v) => v.effectiveFrom)).toEqual(['2026-12-01', '2026-06-01']);
  });

  it('deletes one version, and 404s for one that does not exist', async () => {
    const { save, del } = setup();
    await save.execute('u1', 'payCycle', {
      effectiveFrom: '2027-01-01',
      payload: { prorationBasis: 'FIXED_26', payDay: 5 },
      scope: ORG,
      note: null,
    });
    expect((await del.execute('u1', 'payCycle', ORG, '2027-01-01')).versions).toHaveLength(0);
    await expect(del.execute('u1', 'payCycle', ORG, '2027-01-01')).rejects.toThrow('no change');
  });

  it('resolves scoped versions for a person', async () => {
    const { save, repo } = setup();
    const reader = new HrPolicyReader(repo, HR_POLICIES);
    const probation = (payDay: number) => ({ prorationBasis: 'WORKING_DAYS' as const, payDay });
    await save.execute('u1', 'payCycle', { effectiveFrom: '2026-01-01', payload: probation(3), scope: ORG, note: null });
    await save.execute('u1', 'payCycle', {
      effectiveFrom: '2026-01-01',
      payload: probation(12),
      scope: { level: 'EMPLOYMENT_TYPE', ref: 'CONTRACTUAL' },
      note: null,
    });
    expect((await reader.on('payCycle', '2026-05-01', { employmentType: 'SALARIED' })).payDay).toBe(3);
    expect((await reader.on('payCycle', '2026-05-01', { employmentType: 'CONTRACTUAL' })).payDay).toBe(12);
    expect((await reader.on('payCycle', '2025-05-01')).payDay).toBe(7); // the default
  });
});

describe('employee HR profile', () => {
  const member: StaffRecord = {
    id: 'u9',
    name: 'Asha',
    role: 'SALES',
    designation: null,
    attendanceType: 'GPS',
    fixedSalary: 20000,
    employmentType: 'SALARIED',
    payBasis: null,
    dailyRate: 0,
    weeklyOff: null,
    active: true,
  };
  const staff: StaffDirectoryPort = { all: async () => [member], one: async (id) => (id === member.id ? member : null) };

  it('allows editing completed personal details and operational rules without reopening', async () => {
    const directory = { ...staff, one: async () => ({ ...member, detailsOpen: false }) };
    const { store, audit } = profiles();
    const uc = new EmployeeProfileUseCases(store, directory, people, new HrPolicyReader(setup().repo, HR_POLICIES), audit, clock('2026-12-01'));
    await expect(uc.update('admin', 'u9', { skills: 'Design' })).resolves.toMatchObject({ skills: 'Design' });
    await expect(uc.update('admin', 'u9', { overtime: { type: 'NONE' } })).resolves.toMatchObject({ overtime: { type: 'NONE' } });
  });

  function profiles() {
    const { repo, audit } = setup();
    const store = new FakeProfiles();
    const emit = vi.fn();
    return { store, audit, emit, uc: new EmployeeProfileUseCases(store, staff, people, new HrPolicyReader(repo, HR_POLICIES), audit, clock('2026-12-01'), null, { emit }) };
  }

  it('alerts on department assignment but not a repeated save', async () => {
    const { uc, emit } = profiles();
    await uc.update('admin', 'u9', { departmentId: 'a' });
    await uc.update('admin', 'u9', { departmentId: 'a' });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('employee.departmentChanged', {
      userId: 'u9', before: null, after: 'a',
    });
  });

  it('makes the one-line address from its parts, and copies the present one when asked', async () => {
    const { uc } = profiles();
    const p = await uc.update('admin', 'u9', {
      presentAddressParts: { line1: '12 MG Road', city: 'Pune', state: 'Maharashtra', pin: '411001', landmark: 'City Mall' },
      addressSame: true,
    });
    expect(p.presentAddress).toBe('12 MG Road, Near City Mall, Pune, Maharashtra, 411001');
    expect(p.permanentAddressParts?.city).toBe('Pune');
    expect(p.permanentAddress).toBe(p.presentAddress);
  });

  it('overtime for a person: company by default, their own rate, or none; a rate only stays with a custom one', async () => {
    const { uc } = profiles();
    expect((await uc.get({ id: 'admin', canViewAll: true }, 'u9')).overtime).toEqual({ type: 'COMPANY' });
    expect((await uc.update('admin', 'u9', { overtime: { type: 'CUSTOM', ratePerHour: 150 } })).overtime).toEqual({ type: 'CUSTOM', ratePerHour: 150 });
    expect((await uc.update('admin', 'u9', { overtime: { type: 'NONE', ratePerHour: 150 } })).overtime).toEqual({ type: 'NONE' });
    await expect(uc.update('admin', 'u9', { overtime: { type: 'CUSTOM' } })).rejects.toThrow('overtime rate');
  });

  it('keeps the earlier-employer summary in step with the list of earlier jobs', async () => {
    const { uc } = profiles();
    const p = await uc.update('admin', 'u9', {
      previousJobs: [
        { employer: 'Acme Interiors', role: 'Designer', years: 2.5 },
        { employer: 'Beta Woodworks', role: '', years: 1 },
      ],
    });
    expect(p).toMatchObject({ previousEmployer: 'Acme Interiors', previousRole: 'Designer', experienceYears: 3.5 });
    const cleared = await uc.update('admin', 'u9', { previousJobs: [] });
    expect(cleared).toMatchObject({ previousEmployer: null, experienceYears: null });
  });

  it('fills probation end from the policy when a joining date is set', async () => {
    const { uc } = profiles();
    const p = await uc.update('admin', 'u9', { joiningDate: '2026-08-31', employeeCode: 'VK-001' });
    expect(p.probationEndsOn).toBe('2027-02-28'); // no 31 Feb: the anniversary is 1 Mar
    expect(p.updatedByName).toBe('Name admin');
  });

  it('saves the probation of someone who joined long ago as completed, not overdue', async () => {
    const events: Array<{ type: string; date: string }> = [];
    const { store, audit } = profiles();
    const repo = setup().repo;
    const uc = new EmployeeProfileUseCases(store, staff, people, new HrPolicyReader(repo, HR_POLICIES), audit, clock('2026-12-01'), { add: async (e) => void events.push(e), forUser: async () => [] });
    const p = await uc.update('admin', 'u9', { joiningDate: '2025-02-03' });
    expect(p.probationEndsOn).toBe('2025-08-02');
    expect(p.confirmedOn).toBe('2025-08-02');
    expect(events).toEqual([expect.objectContaining({ type: 'PROBATION_CONFIRMED', date: '2025-08-02' })]);
  });

  it('keeps no probation when none is asked for, even for an old joining date', async () => {
    const { uc } = profiles();
    const p = await uc.update('admin', 'u9', { joiningDate: '2025-02-03', probationEndsOn: null });
    expect(p.probationEndsOn).toBeNull();
    expect(p.confirmedOn).toBeNull();
  });

  it('keeps an explicit opt-out through later edits and job saves', async () => {
    const { uc } = profiles();
    await uc.update('admin', 'u9', { joiningDate: '2026-08-31', probationEndsOn: null });
    expect((await uc.update('admin', 'u9', { skills: 'Design' })).probationEndsOn).toBeNull();
    expect((await uc.update('admin', 'u9', { joiningDate: '2026-08-31' })).probationEndsOn).toBeNull();
  });

  it('keeps a probation end that was given', async () => {
    const { uc } = profiles();
    const p = await uc.update('admin', 'u9', { joiningDate: '2026-01-10', probationEndsOn: '2026-03-31' });
    expect(p.probationEndsOn).toBe('2026-03-31');
  });

  it('refuses a duplicate employee code and dates before joining', async () => {
    const { uc, store } = profiles();
    store.rows.set('other', { ...(await uc.get({ id: 'x', canViewAll: true }, 'u9')), userId: 'other', employeeCode: 'VK-001' } as never);
    await expect(uc.update('admin', 'u9', { employeeCode: 'VK-001' })).rejects.toThrow('already used');
    await expect(uc.update('admin', 'u9', { joiningDate: '2026-05-01', contractEndsOn: '2026-04-01' })).rejects.toThrow(
      'cannot end before',
    );
  });

  it('lets people read only their own profile unless they manage employees', async () => {
    const { uc } = profiles();
    await expect(uc.get({ id: 'someone', canViewAll: false }, 'u9')).rejects.toThrow();
    await expect(uc.get({ id: 'u9', canViewAll: false }, 'u9')).resolves.toMatchObject({ userId: 'u9', status: 'ACTIVE' });
  });

  it('audits changes and masks account numbers', async () => {
    const { uc, audit } = profiles();
    await uc.update('admin', 'u9', { bankAccountNumber: '123456789012' });
    const entry = audit.rows.at(-1)!;
    expect(entry.entity).toBe('employeeProfile');
    expect(entry.after).toMatchObject({ bankAccountNumber: '••••9012' });
  });

  it('works out probation ends across month lengths', () => {
    expect(probationEndFrom('2026-01-15', 6)).toBe('2026-07-14');
    expect(probationEndFrom('2026-01-31', 1)).toBe('2026-02-28');
    expect(probationEndFrom('2026-03-01', 6)).toBe('2026-08-31');
    expect(probationEndFrom('2026-11-01', 3)).toBe('2027-01-31');
  });
});

describe('which rule applies, and who a change would reach', () => {
  const people: StaffRecord[] = [
    { id: 'u1', name: 'Dev', role: 'DESIGNER', designation: 'Senior Designer', attendanceType: 'BIOMETRIC', fixedSalary: 0, employmentType: 'SALARIED', payBasis: null, dailyRate: 0, weeklyOff: null, active: true },
    { id: 'u2', name: 'Sneha', role: 'SALES', designation: 'Sales', attendanceType: 'BIOMETRIC', fixedSalary: 0, employmentType: 'SALARIED', payBasis: null, dailyRate: 0, weeklyOff: null, active: true },
    { id: 'u3', name: 'Gone', role: 'DESIGNER', designation: 'Designer', attendanceType: 'BIOMETRIC', fixedSalary: 0, employmentType: 'SALARIED', payBasis: null, dailyRate: 0, weeklyOff: null, active: false },
  ];
  function insight() {
    const t = setup();
    const ui = new PolicyInsightUseCases(t.repo, { all: async () => people, one: async (id) => people.find((p) => p.id === id) ?? null }, { names: async (ids) => new Map(ids.map((i) => [i, `N-${i}`])) }, HR_POLICIES, clock('2026-12-01'));
    return { ...t, ui };
  }
  const probation = (payDay: number) => ({ prorationBasis: 'WORKING_DAYS' as const, payDay });

  it('explains a person: their own rule beats their role beats the company', async () => {
    const { save, ui } = insight();
    await save.execute('a', 'payCycle', { effectiveFrom: '2026-01-01', payload: probation(3), scope: ORG, note: null });
    await save.execute('a', 'payCycle', { effectiveFrom: '2026-01-01', payload: probation(2), scope: { level: 'ROLE', ref: 'DESIGNER' }, note: 'Designers confirm faster' });
    let e = await ui.explain('payCycle', 'u1');
    expect(e).toMatchObject({ value: probation(2), isDefault: false, source: { scope: { level: 'ROLE', ref: 'DESIGNER' }, note: 'Designers confirm faster', changedByName: 'N-a' } });
    expect(e.chain.map((c) => [c.level, c.won])).toEqual([['EMPLOYEE', false], ['ROLE', true], ['EMPLOYMENT_TYPE', false], ['ORG', false]]);
    await save.execute('a', 'payCycle', { effectiveFrom: '2026-05-01', payload: probation(1), scope: { level: 'EMPLOYEE', ref: 'u1' }, note: null });
    e = await ui.explain('payCycle', 'u1', '2026-06-01');
    expect(e.value).toEqual(probation(1));
    expect((await ui.explain('payCycle', 'u2')).value).toEqual(probation(3)); // company rule
    await expect(ui.explain('payCycle', 'nobody-000000000000000000')).rejects.toThrow('No such staff');
  });

  it('previews who a rule would change, active staff only, without saving', async () => {
    const { save, repo, ui } = insight();
    await save.execute('a', 'payCycle', { effectiveFrom: '2026-01-01', payload: probation(3), scope: ORG, note: null });
    const p = await ui.preview('payCycle', { effectiveFrom: '2026-12-01', payload: probation(6), scope: { level: 'ROLE', ref: 'DESIGNER' } });
    expect(p.considered).toBe(2);
    expect(p.changed).toEqual([{ userId: 'u1', name: 'Dev', before: probation(3), after: probation(6) }]);
    expect((await repo.list('payCycle')).length).toBe(1); // nothing stored
    const same = await ui.preview('payCycle', { effectiveFrom: '2026-12-01', payload: probation(3), scope: { level: 'ROLE', ref: 'DESIGNER' } });
    expect(same.changed).toEqual([]);
  });

  it('company-only settings refuse rules for a person or role', async () => {
    const { save, ui } = insight();
    const body = { effectiveFrom: '2026-12-01', payload: HR_POLICIES['leaveYear'].default, scope: { level: 'ROLE' as const, ref: 'DESIGNER' }, note: null };
    await expect(save.execute('a', 'leaveYear', body)).rejects.toThrow('applies to the whole company');
    await expect(ui.preview('leaveYear', body)).rejects.toThrow('whole company');
    const prob = { effectiveFrom: PROBATION_BASE_DATE, payload: { months: 3, noticeDays: 30 }, scope: { level: 'ROLE' as const, ref: 'DESIGNER' }, note: null };
    await expect(save.execute('a', 'probation', prob)).rejects.toThrow('applies to the whole company');
  });

  it('probation is one value under the fixed base date, saved without a note and overwritten', async () => {
    const { save, repo } = setup();
    const body = (months: number, noticeDays: number) => ({ effectiveFrom: PROBATION_BASE_DATE, payload: { months, noticeDays }, scope: ORG, note: null });
    await save.execute('u1', 'probation', body(3, 30));
    await save.execute('u1', 'probation', body(4, 45));
    const rows = await repo.list('probation');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ effectiveFrom: PROBATION_BASE_DATE, payload: { months: 4, noticeDays: 45 }, note: null });
    await expect(save.execute('u1', 'probation', { ...body(3, 30), payload: { months: 3, noticeDaysConfirmed: 30 } })).rejects.toBeInstanceOf(AppError);
  });

  it('weekly days off and overtime are company-only, like probation; a shift can also be one person’s', async () => {
    const { HR_POLICIES } = await import('../../domain/policy.registry.js');
    for (const t of ['probation', 'weeklyOff', 'overtime'] as const) expect(HR_POLICIES[t].scopes).toEqual(['ORG']);
    expect(HR_POLICIES.attendance.scopes).toContain('EMPLOYEE');
  });
});

describe('shifts and weekly days off start from a month', () => {
  const att = HR_POLICIES.attendance.default;
  const later = { ...att, graceMinutes: att.graceMinutes + 10 };
  const BASE = '2000-01-01';

  it('allows the base date only for the very first save', async () => {
    const { save } = setup();
    await save.execute('u1', 'attendance', { effectiveFrom: BASE, payload: att, scope: ORG, note: null });
    await expect(save.execute('u1', 'attendance', { effectiveFrom: BASE, payload: later, scope: ORG, note: null })).rejects.toThrow(/month after this one/);
  });

  it('rejects the current month, past months and days that are not the 1st', async () => {
    const { save } = setup('2026-12-12');
    for (const effectiveFrom of ['2026-12-01', '2026-11-01', '2027-01-15']) {
      await expect(save.execute('u1', 'weeklyOff', { effectiveFrom, payload: { rule: 'SUN' }, scope: ORG, note: null })).rejects.toThrow();
    }
    const ok = await save.execute('u1', 'weeklyOff', { effectiveFrom: '2027-01-01', payload: { rule: 'SUN' }, scope: ORG, note: null });
    expect(ok.versions).toHaveLength(1);
  });

  it('rejects a month whose payroll is finalized', async () => {
    const { save } = setup('2026-12-12', ['2027-01']);
    await expect(save.execute('u1', 'attendance', { effectiveFrom: '2027-01-01', payload: later, scope: ORG, note: null })).rejects.toThrow(/finalized/);
  });

  it('leaves overtime and probation dateless', async () => {
    const { save } = setup('2026-12-12');
    await save.execute('u1', 'overtime', { effectiveFrom: BASE, payload: HR_POLICIES.overtime.default, scope: ORG, note: null });
    await save.execute('u1', 'overtime', { effectiveFrom: BASE, payload: HR_POLICIES.overtime.default, scope: ORG, note: null });
  });

  it('keeps past months on the old rule and starts the new one from its month', async () => {
    const { save, list } = setup('2026-12-12');
    await save.execute('u1', 'attendance', { effectiveFrom: BASE, payload: att, scope: ORG, note: null });
    await save.execute('u1', 'attendance', { effectiveFrom: '2027-01-01', payload: later, scope: ORG, note: null });
    const [p] = await list.execute('attendance');
    const versions = p!.versions.filter((v) => v.scope.level === 'ORG') as unknown as PolicyVersion<typeof att>[];
    expect(resolvePolicy(versions, att, '2026-12-01').payload.graceMinutes).toBe(att.graceMinutes);
    expect(resolvePolicy(versions, att, '2026-12-31').payload.graceMinutes).toBe(att.graceMinutes);
    expect(resolvePolicy(versions, att, '2027-01-01').payload.graceMinutes).toBe(later.graceMinutes);
  });
});
