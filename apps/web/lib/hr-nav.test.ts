import { describe, expect, it } from 'vitest';
import type { PermissionRow } from '@vastu/contracts';
import { hrLanding, hrTabsFor } from './hr-nav';

const row = (over: Record<string, { level: 'NONE' | 'VIEW' | 'EDIT'; scope: 'OWN' | 'ALL' }>) =>
  new Proxy(over, { get: (t, k) => t[k as string] ?? { level: 'NONE', scope: 'OWN' } }) as unknown as PermissionRow;

describe('hrTabsFor', () => {
  it('Admin sees every tab', () => {
    expect(hrTabsFor('ADMIN').map((t) => t.label)).toContain('HR Masters');
  });
  it('staff with own-scope access see only their own pages', () => {
    const tabs = hrTabsFor(
      'DESIGNER',
      row({ attendance: { level: 'EDIT', scope: 'OWN' }, leave: { level: 'EDIT', scope: 'OWN' } }),
    );
    expect(tabs.map((t) => t.label)).toEqual(['Attendance', 'Leave', 'Payslips', 'Expenses']);
    expect(hrLanding(tabs)).toBe('/hr/attendance');
  });
  it('HR with all-scope access lands on the overview', () => {
    const all = { level: 'EDIT', scope: 'ALL' } as const;
    const tabs = hrTabsFor('HR', row({ attendance: all, employees: all, leave: all, salary: all, hrSettings: all }));
    expect(hrLanding(tabs)).toBe('/hr/overview');
  });
  it('without permissions loaded, only self-service pages show', () => {
    expect(hrTabsFor('SALES').every((t) => t.selfService)).toBe(true);
  });
});
