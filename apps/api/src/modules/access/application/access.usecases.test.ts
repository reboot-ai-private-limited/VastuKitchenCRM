import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_MATRIX, type PermissionMatrix } from '@vastu/contracts';
import { can, hidesMoney, useMatrix } from '@/shared/access/permissions.js';
import { scopeFor } from '@/shared/access/scope.js';
import { AccessUseCases, complete, type StoredMatrix } from './access.usecases.js';

class FakeStore {
  saved: StoredMatrix | null = null;
  async load() {
    return this.saved;
  }
  async save(v: StoredMatrix) {
    this.saved = v;
  }
}
const people = { names: async (ids: string[]) => new Map(ids.map((i) => [i, `name-${i}`])) };
const clone = (m: PermissionMatrix) => structuredClone(m);

afterEach(() => useMatrix(DEFAULT_MATRIX));

describe('roles & permissions matrix', () => {
  it('the defaults are the old fixed rules', () => {
    expect(can('OFFICE', 'stocks')).toBe(true);
    expect(can('SALES', 'stocks')).toBe(false);
    expect(can('HR', 'salary', 'EDIT')).toBe(true);
    expect(can('DISPATCH', 'projects')).toBe(true);
    expect(can('DISPATCH', 'leads')).toBe(true);
    expect(can('DISPATCH', 'leads', 'EDIT')).toBe(false);
    expect(hidesMoney('DISPATCH')).toBe(true);
    expect(hidesMoney('ACCOUNTS')).toBe(false);
    expect(scopeFor({ role: 'OFFICE' }, 'leads')).toBe('all');
    expect(scopeFor({ role: 'SALES' }, 'leads')).toBe('assigned');
    // Admin is always everything, a customer never anything in the staff matrix.
    expect(can('ADMIN', 'settings', 'EDIT')).toBe(true);
    expect(can('CUSTOMER', 'projects')).toBe(false);
  });

  it('an Admin edit applies at once and survives a restart', async () => {
    const store = new FakeStore();
    const uc = new AccessUseCases(store, people, () => new Date('2026-12-01T10:00:00Z'));
    const m = clone(DEFAULT_MATRIX);
    m.PRODUCTION.stocks = { level: 'VIEW', scope: 'ALL' };
    m.SALES.leads = { level: 'EDIT', scope: 'ALL' };
    m.ADMIN.settings = { level: 'NONE', scope: 'OWN' }; // ignored: Admin is always everything
    const dto = await uc.save('admin1', m);
    expect(dto.updatedBy).toEqual({ id: 'admin1', name: 'name-admin1' });
    expect(can('PRODUCTION', 'stocks')).toBe(true);
    expect(scopeFor({ role: 'SALES' }, 'leads')).toBe('all');
    expect(can('ADMIN', 'settings', 'EDIT')).toBe(true);

    useMatrix(DEFAULT_MATRIX); // "restart"
    await new AccessUseCases(store, people).load();
    expect(can('PRODUCTION', 'stocks')).toBe(true);
  });

  it('a matrix saved before a role or section existed gets the defaults for it', () => {
    const old = clone(DEFAULT_MATRIX) as Record<string, unknown>;
    delete old['INSTALLATION'];
    delete (old['SALES'] as Record<string, unknown>)['payments'];
    const m = complete(old);
    expect(m.INSTALLATION).toEqual(DEFAULT_MATRIX.INSTALLATION);
    expect(m.SALES.payments).toEqual(DEFAULT_MATRIX.SALES.payments);
  });

  it('turning Money off hides payments; reset brings the defaults back', async () => {
    const uc = new AccessUseCases(new FakeStore(), people);
    const m = clone(DEFAULT_MATRIX);
    m.SALES.payments = { level: 'NONE', scope: 'OWN' };
    await uc.save('admin1', m);
    expect(hidesMoney('SALES')).toBe(true);
    await uc.reset('admin1');
    expect(hidesMoney('SALES')).toBe(false);
    expect(uc.mine('HR').salary.level).toBe('EDIT');
  });
});
