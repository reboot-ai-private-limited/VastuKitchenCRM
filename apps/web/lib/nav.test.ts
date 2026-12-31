import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MATRIX, ROLE_NAMES, type PermissionRow, type RoleName } from '@vastu/contracts';
import { NAV, isActive, landingFor, navFor } from './nav';
import { groupOf, refHref } from './notifications';

const labels = (role: RoleName) => navFor(role).map((i) => i.label);

describe('navigation per role (docs/05-design/layout-and-navigation.md)', () => {
  it('shows agent evaluation only to admins in development', () => {
    try {
      vi.stubEnv('NODE_ENV', 'development');
      expect(labels('ADMIN')).toContain('Agent evaluation');
      expect(labels('HR')).not.toContain('Agent evaluation');
      vi.stubEnv('NODE_ENV', 'production');
      expect(labels('ADMIN')).not.toContain('Agent evaluation');
      vi.stubEnv('NODE_ENV', 'test');
      expect(labels('ADMIN')).not.toContain('Agent evaluation');
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('Admin sees everything', () => {
    expect(labels('ADMIN')).toEqual([
      'Dashboard',
      'Leads',
      'Brochures',
      'Proposals',
      'Customers',
      'WhatsApp',
      'Projects',
      'To-dos',
      'Complaints',
      'Gate pass',
      'Stock',
      'Cut pieces',
      'Receipts',
      'Deliveries',
      'Internal moves',
      'Racks',
      'Analytics',
      'Products',
      'Cut pieces',
      'Purchase',
      'Sales',
      'Vendors',
      'Masters',
      'Overview',
      'Employees',
      'Attendance',
      'Leave',
      'Overtime',
      'Payroll',
      'Payslips',
      'Expenses',
      'HR Documents',
      'Reports',
      'HR Masters',
      'App access',
      'Settings',
    ]);
  });

  it('HR sees the dashboard (attendance view), attendance, employees, salary and HR settings only', () => {
    expect(labels('HR')).toEqual([
      'Dashboard',
      'Overview',
      'Employees',
      'Attendance',
      'Leave',
      'Overtime',
      'Payroll',
      'Payslips',
      'Expenses',
      'HR Documents',
      'Reports',
      'HR Masters',
      'App access',
    ]);
  });

  it('Sales, Office, Designer, Technician', () => {
    expect(labels('SALES')).toEqual([
      'Leads',
      'Brochures',
      'Proposals',
      'Customers',
      'WhatsApp',
      'Projects',
      'To-dos',
      'Complaints',
      'Attendance',
      'Leave',
      'Payslips',
    'Expenses',
    ]);
    expect(labels('OFFICE')).toEqual([
      'Leads',
      'Customers',
      'Projects',
      'To-dos',
      'Complaints',
      'Stock',
      'Cut pieces',
      'Receipts',
      'Deliveries',
      'Internal moves',
      'Racks',
      'Analytics',
      'Products',
      'Cut pieces',
      'Purchase',
      'Sales',
      'Vendors',
      'Masters',
      'Attendance',
      'Leave',
      'Payslips',
      'Expenses',
      'App access',
    ]);
    expect(labels('DESIGNER')).toEqual([
      'Leads',
      'Projects',
      'To-dos',
      'Complaints',
      'Attendance',
      'Leave',
      'Payslips',
    'Expenses',
    ]);
    expect(labels('TECHNICIAN')).toEqual([
      'Projects',
      'To-dos',
      'Complaints',
      'Attendance',
      'Leave',
      'Payslips',
    'Expenses',
    ]);
  });

  it('each warehouse job opens with its own permission; Stocks opens them all', () => {
    const grant = (over: Partial<PermissionRow>) =>
      navFor('PRODUCTION', { ...DEFAULT_MATRIX.PRODUCTION, ...over })
        .map((i) => i.href)
        .filter((h) => h.startsWith('/warehouse') || h.startsWith('/inventory'));
    const view = { level: 'VIEW', scope: 'ALL' } as const;
    const all = ['stock', 'cut-pieces', 'receipts', 'deliveries', 'moves', 'racks'].map((p) => `/warehouse/${p}`);

    expect(grant({ warehouse: view })).toEqual(['/warehouse/stock', '/warehouse/cut-pieces', '/warehouse/racks']);
    expect(grant({ deliveries: view })).toEqual(['/warehouse/deliveries']);
    expect(grant({ stocks: view })).toEqual(expect.arrayContaining(all));
    expect(grant({})).toEqual([]);
  });

  it('a team that only views leads gets "My leads" while it is on one', () => {
    const row = DEFAULT_MATRIX.DISPATCH;
    const menu = (onALead: boolean) => navFor('DISPATCH', row, false, onALead).map((i) => i.label);
    expect(menu(false)).not.toContain('My leads');
    expect(menu(true)).toContain('My leads');
    expect(menu(true)).not.toContain('Leads');
    // A leads team keeps its normal item, whether or not it is on a lead.
    expect(navFor('SALES', DEFAULT_MATRIX.SALES).map((i) => i.label)).toContain('Leads');
  });

  it('in Factory, only the team lead sees Gate pass', () => {
    const menu = (isLead: boolean) => navFor('FACTORY', null, isLead).map((i) => i.label);
    expect(menu(true)).toContain('Gate pass');
    expect(menu(false)).not.toContain('Gate pass');
  });

  it('operations teams and estimation work from Projects (production is a tab inside each project)', () => {
    const extra: Partial<Record<RoleName, string[]>> = {
      FACTORY: ['Gate pass', 'Stock', 'Cut pieces', 'Receipts', 'Internal moves', 'Racks'],
      DISPATCH: ['Gate pass', 'Stock', 'Cut pieces', 'Deliveries', 'Racks'],
    };
    for (const role of ['PRODUCTION', 'FACTORY', 'DISPATCH', 'ACCOUNTS', 'INSTALLATION'] as const) {
      expect(labels(role)).toEqual([
        ...(role === 'ACCOUNTS' ? ['Customers'] : []),
        'Projects',
        'To-dos',
        'Complaints',
        ...(extra[role] ?? []),
        'Attendance',
        'Leave',
        'Payslips',
      'Expenses',
      ]);
      expect(landingFor(role)).toBe('/projects');
    }
    // Estimation works on leads (the estimate) and on projects (the final BOQ).
    expect(labels('ESTIMATION')).toEqual([
      'Leads',
      'Projects',
      'To-dos',
      'Complaints',
      'Attendance',
      'Leave',
      'Payslips',
    'Expenses',
    ]);
    expect(landingFor('ESTIMATION')).toBe('/leads');
  });

  it('a customer sees only their project and complaints (no to-dos, no staff pages)', () => {
    expect(labels('CUSTOMER')).toEqual(['Projects', 'Complaints']);
  });

  it('shows no CRM pages to workers even with stale permissions', () => {
    expect(navFor('WORKER')).toEqual([]);
    expect(navFor('WORKER', DEFAULT_MATRIX.ADMIN)).toEqual([]);
  });

  it('every login role has a landing page it can open', () => {
    for (const role of ROLE_NAMES.filter((r) => r !== 'WORKER')) {
      const href = landingFor(role);
      expect(
        href === '/' ? ['ADMIN', 'HR'].includes(role) : navFor(role).some((i) => i.href === href),
      ).toBe(true);
    }
  });

  it('only the Admin gets Settings; nothing is listed twice', () => {
    expect(NAV.find((i) => i.href === '/settings')?.roles).toEqual(['ADMIN']);
    expect(new Set(NAV.map((i) => i.href)).size).toBe(NAV.length);
  });

  it('marks the active item (the dashboard only on an exact match)', () => {
    expect(isActive('/', '/')).toBe(true);
    expect(isActive('/', '/leads')).toBe(false);
    expect(isActive('/leads', '/leads/abc')).toBe(true);
    expect(isActive('/leads', '/leadsx')).toBe(false);
    expect(isActive('/brochures', '/brochures/abc')).toBe(true);
    expect(isActive('/proposals', '/brochures/abc')).toBe(false);
  });
});

describe('menu from the roles & permissions matrix', () => {
  it('with the default matrix, every role sees exactly the built-in menu', async () => {
    const { DEFAULT_MATRIX, STAFF_ROLES } = await import('@vastu/contracts');
    for (const role of STAFF_ROLES) {
      expect(navFor(role, DEFAULT_MATRIX[role]).map((i) => i.label)).toEqual(labels(role));
    }
  });
  it('an Admin edit shows or hides pages', async () => {
    const { DEFAULT_MATRIX } = await import('@vastu/contracts');
    const row = structuredClone(DEFAULT_MATRIX.PRODUCTION);
    row.stocks = { level: 'VIEW', scope: 'ALL' };
    row.complaints = { level: 'NONE', scope: 'OWN' };
    const menu = navFor('PRODUCTION', row).map((i) => i.label);
    expect(menu).toContain('Stock');
    expect(menu).toContain('Masters');
    expect(menu).not.toContain('Complaints');
  });

  it('shows WhatsApp only when NEXT_PUBLIC_DEMO=1', () => {
    const prev = process.env.NEXT_PUBLIC_DEMO;
    try {
      process.env.NEXT_PUBLIC_DEMO = '1';
      expect(labels('SALES')).toContain('WhatsApp');
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_DEMO;
      else process.env.NEXT_PUBLIC_DEMO = prev;
    }
  });
});

describe('notification deep links (docs/05-design/api-map.md §10)', () => {
  it('routes every kind of reference', () => {
    expect(refHref({ kind: 'LEAD', id: 'l1' })).toBe('/leads/l1');
    expect(refHref({ kind: 'PROPOSAL', id: 'p1' })).toBe('/proposals/p1');
    expect(refHref({ kind: 'COMPLAINT', id: 'c1', projectId: 'pr' })).toBe('/complaints/c1');
    expect(refHref({ kind: 'PROJECT', id: 'pr1' })).toBe('/projects/pr1');
    expect(refHref({ kind: 'OPS', id: 'pr1' })).toBe('/projects/pr1?tab=production');
    expect(refHref({ kind: 'PROJECT', id: 'pr1', postId: 'po1' })).toBe('/projects/pr1?post=po1');
    expect(refHref({ kind: 'PROJECT', id: 'pr1', fileId: 'f1' })).toBe(
      '/projects/pr1?file=f1&tab=docs',
    );
    expect(refHref({ kind: 'TODO', id: 't1', projectId: 'pr1' })).toBe(
      '/projects/pr1?tab=todos&todo=t1',
    );
    expect(refHref({ kind: 'TODO', id: 't1' })).toBe('/todos');
    expect(refHref(null)).toBe('/');
  });

  it('groups notification types for their icon', () => {
    expect(groupOf('PROPOSAL_SEEN')).toBe('proposal');
    expect(groupOf('COMPLAINT_OVERDUE')).toBe('complaint');
    expect(groupOf('TODO_ASSIGNED')).toBe('todo');
    expect(groupOf('FILE_SHARED')).toBe('file');
    expect(groupOf('PROJECT_POST')).toBe('project');
    expect(groupOf('EMPLOYEE_ROLE_CHANGED')).toBe('employee');
    expect(groupOf('EMPLOYEE_DEPARTMENT_CHANGED')).toBe('employee');
    expect(groupOf('LEAD_ASSIGNED')).toBe('lead');
  });
});
