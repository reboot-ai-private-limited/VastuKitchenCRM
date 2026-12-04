import { describe, expect, it } from 'vitest';
import type { Department, DepartmentRepositoryPort, EmployeeProfileRepositoryPort, HrAuditPort } from '../../domain/ports.js';
import { DepartmentUseCases } from './departments.usecases.js';

function setup(inDept = 0) {
  const rows: Department[] = [];
  const repo: DepartmentRepositoryPort = {
    async list() { return rows; },
    async find(id) { return rows.find((r) => r.id === id) ?? null; },
    async create(d) { const r = { id: String(rows.length + 1).padStart(24, '0'), ...d }; rows.push(r); return r; },
    async update(id, patch) { const r = rows.find((x) => x.id === id); if (!r) return null; Object.assign(r, patch); return r; },
  };
  const profiles = { async all() { return Array.from({ length: inDept }, () => ({ departmentId: rows[0]?.id ?? null })); } } as unknown as EmployeeProfileRepositoryPort;
  const audit = { async record() {} } as unknown as HrAuditPort;
  return new DepartmentUseCases(repo, profiles, audit, { now: () => new Date() });
}

describe('departments', () => {
  it('adds, counts people and refuses a duplicate name', async () => {
    const uc = setup(2);
    const d = await uc.create('a', { name: 'Design', head: 'Asha', active: true });
    expect(d.employeeCount).toBe(2);
    await expect(uc.create('a', { name: 'design', head: null, active: true })).rejects.toThrow(/already a department/);
  });
  it('will not switch off a department that still has people', async () => {
    const uc = setup(1);
    const d = await uc.create('a', { name: 'Sales', head: null, active: true });
    await expect(uc.update('a', d.id, { name: 'Sales', head: null, active: false })).rejects.toThrow(/Move them first/);
  });
});
