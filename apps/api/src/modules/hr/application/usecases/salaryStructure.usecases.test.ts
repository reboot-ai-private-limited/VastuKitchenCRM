import { describe, expect, expectTypeOf, it } from 'vitest';
import type { IndiaStatutoryDto, SalaryComponentDto } from '@vastu/contracts';
import { HR_POLICIES } from '../../domain/policy.registry.js';
import { type ComponentDef, type IndiaStatutoryConfig } from '../../engine/index.js';
import { TEST_STRUCTURES } from '../../engine/testStructures.js';
import type {
  EmployeeProfile,
  EmployeeProfileRepositoryPort,
  HrAuditEntry,
  HrAuditPort,
  HrPolicyRepositoryPort,
  SalaryRevision,
  SalaryRevisionRepositoryPort,
  SalaryTemplate,
  SalaryTemplateRepositoryPort,
  StaffRecord,
  StoredPolicyVersion,
} from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';
import { HrPolicyReader } from './hrSettings.usecases.js';
import { revisionOn, SalaryStructureUseCases } from './salaryStructure.usecases.js';

class FakeTemplates implements SalaryTemplateRepositoryPort {
  rows: SalaryTemplate[] = [];
  async list() {
    return structuredClone(this.rows);
  }
  async find(id: string) {
    return structuredClone(this.rows.find((r) => r.id === id) ?? null);
  }
  async findByName(name: string) {
    return this.rows.find((r) => r.name.toLowerCase() === name.toLowerCase()) ?? null;
  }
  async create(t: Omit<SalaryTemplate, 'id'>) {
    const row = { ...structuredClone(t), id: `t${this.rows.length + 1}` };
    this.rows.push(row);
    return structuredClone(row);
  }
  async update(id: string, t: Omit<SalaryTemplate, 'id'>) {
    const i = this.rows.findIndex((r) => r.id === id);
    if (i < 0) return null;
    this.rows[i] = { ...structuredClone(t), id };
    return structuredClone(this.rows[i]!);
  }
}

class FakeRevisions implements SalaryRevisionRepositoryPort {
  rows: SalaryRevision[] = [];
  private seq = 0;
  async forUser(userId: string) {
    return structuredClone(this.rows.filter((r) => r.userId === userId));
  }
  async all() {
    return structuredClone(this.rows);
  }
  async upsert(r: Omit<SalaryRevision, 'id'>) {
    const i = this.rows.findIndex((x) => x.userId === r.userId && x.effectiveFrom === r.effectiveFrom);
    const row = { ...structuredClone(r), id: i >= 0 ? this.rows[i]!.id : `r${++this.seq}` };
    if (i >= 0) this.rows[i] = row;
    else this.rows.push(row);
    return structuredClone(row);
  }
  async remove(userId: string, id: string) {
    const n = this.rows.length;
    this.rows = this.rows.filter((r) => !(r.userId === userId && r.id === id));
    return this.rows.length < n;
  }
}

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

const profilesWith = (state: string | null): EmployeeProfileRepositoryPort => ({
  find: async (userId) => ({ userId, workState: state }) as EmployeeProfile,
  all: async () => [], findByCode: async () => null, remove: async () => undefined,
  save: async () => {},
});

const person = (id: string, name: string): StaffRecord => ({
  id,
  name,
  role: 'SALES',
  designation: null,
  attendanceType: 'GPS',
  fixedSalary: 0,
  employmentType: 'SALARIED',
  payBasis: null,
  dailyRate: 0,
  weeklyOff: null,
  active: true,
});

function setup(today = '2026-12-01') {
  const templates = new FakeTemplates();
  const revisions = new FakeRevisions();
  const policies = new FakePolicies();
  const audit: HrAuditEntry[] = [];
  const auditPort: HrAuditPort = { record: async (e) => void audit.push({ ...e, id: String(audit.length) }), list: async () => audit };
  const clock: BusinessClock = { now: () => new Date(`${today}T06:00:00Z`), dateOf: () => today, at: () => new Date() };
  const staff = [person('u1', 'Asha'), person('u2', 'Bina'), { ...person('u3', 'Gone'), active: false }];
  const uc = new SalaryStructureUseCases(
    templates,
    revisions,
    { all: async () => staff, one: async (id) => staff.find((s) => s.id === id) ?? null },
    profilesWith('WB'),
    new HrPolicyReader(policies, HR_POLICIES),
    { names: async (ids) => new Map(ids.map((i) => [i, `N${i}`])) },
    auditPort,
    clock,
  );
  return { uc, templates, revisions, policies, audit };
}

const basic30 = TEST_STRUCTURES['basic-30']!;
const saveBasic30 = (uc: SalaryStructureUseCases) =>
  uc.saveTemplate('admin', null, { name: 'Staff standard', description: null, components: basic30, active: true });

describe('contracts and engine stay in step', () => {
  it('a component and statutory DTO are what the engine takes', () => {
    expectTypeOf<SalaryComponentDto>().toMatchTypeOf<ComponentDef>();
    expectTypeOf<IndiaStatutoryDto>().toMatchTypeOf<IndiaStatutoryConfig>();
  });
});

describe('salary templates', () => {
  it('creates from a preset, rejects broken structures and duplicate names', async () => {
    const { uc, audit } = setup();
    const t = await saveBasic30(uc);
    expect(t.components).toHaveLength(9);
    expect(t.employeeCount).toBe(0);
    expect(audit[0]).toMatchObject({ entity: 'salaryTemplate', action: 'CREATE' });

    await expect(
      uc.saveTemplate('admin', null, {
        name: 'Broken',
        description: null,
        active: true,
        components: [{ code: 'HRA', name: 'HRA', kind: 'EARNING', calc: { type: 'FORMULA', expr: 'GROSS * 0.1' } }],
      }),
    ).rejects.toThrow('Circular formula');
    await expect(saveBasic30(uc)).rejects.toThrow('already a template');
  });

  it('previews a CTC, with a personal rule marked', async () => {
    const { uc } = setup();
    const t = await saveBasic30(uc);
    const b = await uc.preview({ templateId: t.id, ctcAnnual: 300000, overrides: { MEDICAL: { type: 'FIXED', amount: 1250, per: 'MONTH' } } });
    const medical = b.lines.find((l) => l.code === 'MEDICAL')!;
    expect(medical).toMatchObject({ monthly: 125000, overridden: true });
    expect(b.lines.find((l) => l.code === 'OTHER')!.monthly).toBe(733100); // 8581 − 1250
    await expect(uc.preview({ templateId: t.id, ctcAnnual: 300000, overrides: { NOPE: { type: 'BALANCE' } } })).rejects.toThrow(
      'no longer matches',
    );
  });
});

describe("a person's salary", () => {
  it('freezes the breakdown, uses the work state and lists history', async () => {
    const { uc } = setup('2026-12-01');
    const t = await saveBasic30(uc);
    await uc.setSalary('admin', 'u1', { effectiveFrom: '2026-04-01', templateId: t.id, ctcAnnual: 240000, overrides: {}, note: null });
    const s = await uc.setSalary('admin', 'u1', { effectiveFrom: '2027-04-01', templateId: t.id, ctcAnnual: 300000, overrides: {}, note: 'hike' });
    expect(s.current!.ctcAnnual).toBe(240000); // the hike is upcoming
    expect(s.revisions.map((r) => r.effectiveFrom)).toEqual(['2027-04-01', '2026-04-01']);
    expect(s.current!.breakdown.lines.find((l) => l.code === 'PTAX')!.explain).toContain('(WB)');
    expect(s.revisions[0]!.createdByName).toBe('Nadmin');
  });

  it('lets people see only their own salary unless they manage salaries', async () => {
    const { uc } = setup();
    await expect(uc.employeeSalary({ id: 'u2', canViewAll: false }, 'u1')).rejects.toThrow();
    await expect(uc.employeeSalary({ id: 'u1', canViewAll: false }, 'u1')).resolves.toMatchObject({ current: null });
  });

  it('refuses a CTC the structure cannot fit, and an archived template', async () => {
    const { uc } = setup();
    const t = await uc.saveTemplate('admin', null, {
      name: 'Fixed heavy',
      description: null,
      active: true,
      components: [
        { code: 'FIX', name: 'Fixed', kind: 'EARNING', calc: { type: 'FIXED', amount: 30000, per: 'MONTH' } },
        { code: 'REST', name: 'Rest', kind: 'EARNING', calc: { type: 'BALANCE' } },
      ],
    });
    await expect(uc.setSalary('admin', 'u1', { effectiveFrom: '2026-12-01', templateId: t.id, ctcAnnual: 240000, overrides: {}, note: null })).rejects.toThrow(
      'more than the CTC',
    );
    await uc.saveTemplate('admin', t.id, { name: 'Fixed heavy', description: null, active: false, components: [{ code: 'A', name: 'A', kind: 'EARNING', calc: { type: 'BALANCE' } }] });
    await expect(uc.setSalary('admin', 'u1', { effectiveFrom: '2026-12-01', templateId: t.id, ctcAnnual: 900000, overrides: {}, note: null })).rejects.toThrow(
      'archived',
    );
  });

  it('removes one dated change', async () => {
    const { uc } = setup();
    const t = await saveBasic30(uc);
    const s = await uc.setSalary('admin', 'u1', { effectiveFrom: '2026-04-01', templateId: t.id, ctcAnnual: 240000, overrides: {}, note: null });
    expect((await uc.removeRevision('admin', 'u1', s.revisions[0]!.id)).revisions).toHaveLength(0);
    await expect(uc.removeRevision('admin', 'u1', 'nope')).rejects.toThrow('No such');
  });

  it('gives the monthly gross in force on a date for the salary sheet', async () => {
    const { uc } = setup();
    const t = await saveBasic30(uc);
    await uc.setSalary('admin', 'u1', { effectiveFrom: '2026-04-01', templateId: t.id, ctcAnnual: 240000, overrides: {}, note: null });
    expect((await uc.grossOn('2026-03-31')).has('u1')).toBe(false);
    expect((await uc.grossOn('2026-04-30')).get('u1')).toBe(20000);
  });
});

describe('re-apply', () => {
  it('previews and applies only to people on the template whose figures change', async () => {
    const { uc, templates } = setup('2026-12-01');
    const t = await saveBasic30(uc);
    const other = await uc.saveTemplate('admin', null, { name: 'Other', description: null, active: true, components: [{ code: 'ALL', name: 'All', kind: 'EARNING', calc: { type: 'BALANCE' } }] });
    await uc.setSalary('admin', 'u1', { effectiveFrom: '2026-04-01', templateId: t.id, ctcAnnual: 300000, overrides: {}, note: null });
    await uc.setSalary('admin', 'u2', { effectiveFrom: '2026-04-01', templateId: other.id, ctcAnnual: 300000, overrides: {}, note: null });
    await uc.setSalary('admin', 'u3', { effectiveFrom: '2026-04-01', templateId: t.id, ctcAnnual: 300000, overrides: {}, note: null });

    // Nothing changed yet: listed, not changed.
    const same = await uc.reapply('admin', t.id, { effectiveFrom: '2027-01-01' }, true);
    expect(same.rows.map((r) => [r.name, r.changed])).toEqual([['Asha', false]]);

    // Basic 30% → 40%: Asha changes; Bina is on another template; Gone is inactive.
    const comps = structuredClone(templates.rows[0]!.components);
    comps[0] = { ...comps[0]!, calc: { type: 'PERCENT_OF', percent: 40, of: ['CTC'] } };
    await uc.saveTemplate('admin', t.id, { name: 'Staff standard', description: null, active: true, components: comps });
    const preview = await uc.reapply('admin', t.id, { effectiveFrom: '2027-01-01' }, true);
    expect(preview.applied).toBeNull();
    expect(preview.rows[0]).toMatchObject({ name: 'Asha', changed: true, problem: null });
    expect(preview.rows[0]!.before.gross).toBe(preview.rows[0]!.after!.gross); // CTC the same, split differs
    expect(preview.rows[0]!.after!.deductions).toBeGreaterThan(preview.rows[0]!.before.deductions); // more EPF

    const done = await uc.reapply('admin', t.id, { effectiveFrom: '2027-01-01' }, false);
    expect(done.applied).toBe(1);
    const asha = await uc.employeeSalary({ id: 'admin', canViewAll: true }, 'u1');
    expect(asha.revisions.map((r) => r.effectiveFrom)).toEqual(['2027-01-01', '2026-04-01']);
    expect(asha.revisions[0]!.note).toBe('Re-applied Staff standard');
  });
});

describe('revisionOn', () => {
  it('takes the latest that started on or before the date', () => {
    const rs = [{ effectiveFrom: '2026-04-01' }, { effectiveFrom: '2026-10-01' }];
    expect(revisionOn(rs, '2026-03-31')).toBeNull();
    expect(revisionOn(rs, '2026-10-01')!.effectiveFrom).toBe('2026-10-01');
    expect(revisionOn(rs, '2026-09-30')!.effectiveFrom).toBe('2026-04-01');
  });
});

describe('a structure made for one person', () => {
  it('is saved as theirs, carries the extra part, and can be priced; it cannot become a company template', async () => {
    const { uc } = setup();
    const own = [...basic30, { code: 'MOB', name: 'Mobile allowance', kind: 'EARNING' as const, calc: { type: 'FIXED' as const, amount: 500, per: 'MONTH' as const } }];
    const t = await uc.saveTemplate('admin', null, { name: 'Asha — own structure', description: null, components: own, active: true, personalFor: 'u1' });
    expect(t.personalFor).toBe('u1');
    const shown = await uc.listTemplates();
    expect(shown.filter((x) => !x.personalFor)).toHaveLength(0);
    const b = await uc.preview({ templateId: t.id, ctcAnnual: 360000 });
    expect(b.lines.find((l) => l.code === 'MOB')?.monthly).toBe(50000);
    await expect(uc.saveTemplate('admin', t.id, { name: 'Asha — own structure', description: null, components: own, active: true, personalFor: null })).rejects.toThrow('cannot be turned');
  });
});
