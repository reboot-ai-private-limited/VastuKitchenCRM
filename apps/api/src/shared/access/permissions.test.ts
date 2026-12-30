import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MATRIX, SECTIONS, SECTION_GROUPS, STAFF_ROLES, type RoleName } from '@vastu/contracts';
import { scopeFor } from './scope.js';
import { can, staffSection, withPermissions } from './permissions.js';

const run = (role: RoleName, method: string) => {
  const next = vi.fn();
  staffSection('projects')({ user: { role }, method } as never, {} as never, next);
  return next.mock.calls[0]?.[0] as Error | undefined;
};

describe('staffSection', () => {
  it('lets a customer through: their own records are checked by the use case', () => {
    expect(run('CUSTOMER', 'GET')).toBeUndefined();
    expect(run('CUSTOMER', 'POST')).toBeUndefined();
  });

  it('follows the matrix for staff', () => {
    expect(run('SALES', 'POST')).toBeUndefined();
    expect(run('HR', 'GET')).toBeDefined();
  });
});

describe('default matrix', () => {
  it('lets every team that can be put on a lead open it', () => {
    for (const role of STAFF_ROLES.filter((r) => r !== 'HR' && r !== 'WORKER')) expect(can(role, 'leads', 'VIEW')).toBe(true);
    expect(can('DISPATCH', 'leads', 'EDIT')).toBe(false);
  });

  it('gives workers no CRM access', () => {
    for (const section of SECTIONS) expect(can('WORKER', section, 'VIEW')).toBe(false);
  });

  it('splits warehouse work by team', () => {
    const edits = (role: (typeof STAFF_ROLES)[number]) =>
      (['receipts', 'deliveries', 'moves'] as const).filter((s) => DEFAULT_MATRIX[role][s].level === 'EDIT');
    expect(edits('OFFICE')).toEqual(['receipts', 'deliveries', 'moves']);
    expect(edits('FACTORY')).toEqual(['receipts', 'moves']);
    expect(edits('DISPATCH')).toEqual(['deliveries']);
    expect(edits('SALES')).toEqual([]);
  });

  it('shows every section once on the Settings screen', () => {
    expect([...SECTION_GROUPS.flatMap((g) => g.sections)].sort()).toEqual([...SECTIONS].sort());
  });
});

it('isolates concurrent employees of the same role and respects explicit Own even for a lead', async () => {
  const actor = { role: 'SALES', isLead: true } as const;
  await Promise.all([
    withPermissions('SALES', {
      stocks: { level: 'VIEW', scope: 'ALL' },
      projects: { level: 'NONE', scope: 'ALL' },
      leads: { level: 'VIEW', scope: 'OWN' },
    }, async () => {
      await Promise.resolve();
      expect(can('SALES', 'stocks')).toBe(true);
      expect(can('SALES', 'stocks', 'EDIT')).toBe(false);
      expect(run('SALES', 'GET')).toBeDefined();
      expect(scopeFor(actor, 'leads')).toBe('assigned');
    }),
    withPermissions('SALES', {}, async () => {
      await Promise.resolve();
      expect(can('SALES', 'stocks')).toBe(false);
      expect(run('SALES', 'GET')).toBeUndefined();
      expect(scopeFor(actor, 'leads')).toBe('all');
    }),
  ]);
});

it('keeps proposals and payment information hidden from Measurement despite overrides', () => {
  const grant = { level: 'EDIT', scope: 'ALL' } as const;
  withPermissions('MEASUREMENT', { leads: grant, proposals: grant, payments: grant }, () => {
    expect(can('MEASUREMENT', 'proposals')).toBe(false);
    expect(can('MEASUREMENT', 'payments')).toBe(false);
    expect(scopeFor({ role: 'MEASUREMENT', isLead: true }, 'leads')).toBe('assigned');
  });
});
