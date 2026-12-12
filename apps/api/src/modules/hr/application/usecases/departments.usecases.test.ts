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
    async remove(id) { const i = rows.findIndex((x) => x.id === id); if (i < 0) return false; rows.splice(i, 1); return true; },
  };
  const profiles = { async all() { return Array.from({ length: inDept }, () => ({ departmentId: rows[0]?.id ?? null })); } } as unknown as EmployeeProfileRepositoryPort;
  const audit = { async record() {} } as unknown as HrAuditPort;
  return new DepartmentUseCases(repo, profiles, audit, { now: () => new Date() });
}

describe('departments', () => {
  it('adds, counts people and refuses a duplicate name', async () => {
    const uc = setup(2);
    const d = await uc.create('a', { name: 'Design', active: true, roles: [] });
    expect(d.employeeCount).toBe(2);
    await expect(uc.create('a', { name: 'design', active: true, roles: [] })).rejects.toThrow(/already a department/);
  });
  it('will not switch off a department that still has people', async () => {
    const uc = setup(1);
    const d = await uc.create('a', { name: 'Sales', active: true, roles: [] });
    await expect(uc.update('a', d.id, { name: 'Sales', active: false, roles: [] })).rejects.toThrow(/Move them first/);
  });
  it('a role starts in one department only: giving it to another takes it from the first', async () => {
    const uc = setup(0);
    const a = await uc.create('a', { name: 'Design', active: true, roles: ['DESIGNER'] });
    const b = await uc.create('a', { name: 'Studio', active: true, roles: ['DESIGNER', 'SALES'] });
    const list = await uc.list();
    expect(list.find((d) => d.id === a.id)?.roles).toEqual([]);
    expect(list.find((d) => d.id === b.id)?.roles).toEqual(['DESIGNER', 'SALES']);
  });
  it('deletes a department with nobody in it', async () => {
    const uc = setup(0);
    const d = await uc.create('a', { name: 'Old', active: true, roles: [] });
    await uc.remove('a', d.id);
    expect(await uc.list()).toHaveLength(0);
  });
  it('will not delete a department that has people', async () => {
    const uc = setup(3);
    const d = await uc.create('a', { name: 'Sales', active: true, roles: [] });
    await expect(uc.remove('a', d.id)).rejects.toThrow(/3 people are in Sales/);
  });
  it('says so when the department is missing', async () => {
    await expect(setup().remove('a', 'nope')).rejects.toThrow(/No such department/);
  });
});
