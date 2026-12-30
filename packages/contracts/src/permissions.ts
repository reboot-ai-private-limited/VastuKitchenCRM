import { z } from 'zod';
import type { RoleName } from './auth.js';
import { STAFF_ROLES, type StaffRole } from './auth.js';

/**
 * Roles & permissions master (ADR-0009 rev. 3). The roles stay the fixed departments; WHICH SECTION
 * each role may open, and how far, is a matrix the Admin edits. Fine-grained rules (a stage is
 * worked by its own team, a designer edits their own project's design stage…) stay in code.
 */

export const SECTIONS = [
  'dashboard',
  'leads',
  'visits',
  'proposals',
  'customers',
  'whatsapp',
  'projects',
  'production',
  'todos',
  'complaints',
  'stocks',
  'warehouse',
  'receipts',
  'deliveries',
  'moves',
  'gatePass',
  'attendance',
  'employees',
  'salary',
  'leave',
  'hrSettings',
  'settings',
  'payments',
] as const;
export const sectionSchema = z.enum(SECTIONS);
export type Section = z.infer<typeof sectionSchema>;

/** How the sections are grouped on the Settings screen. Every section appears once. */
export const SECTION_GROUPS: ReadonlyArray<{ label: string; sections: readonly Section[] }> = [
  {
    label: 'Sales',
    sections: ['leads', 'visits', 'proposals', 'customers', 'whatsapp', 'payments'],
  },
  { label: 'Work', sections: ['projects', 'production', 'todos', 'complaints'] },
  {
    label: 'Stock',
    sections: ['stocks', 'warehouse', 'receipts', 'deliveries', 'moves', 'gatePass'],
  },
  { label: 'HR', sections: ['attendance', 'employees', 'salary', 'leave', 'hrSettings'] },
  { label: 'Admin', sections: ['dashboard', 'settings'] },
];

export const SECTION_META: Record<Section, { label: string; description: string }> = {
  dashboard: { label: 'Dashboard', description: 'Company numbers and today’s overview' },
  leads: {
    label: 'Leads',
    description: 'Enquiries, calls, visits, measurement, estimate. View = the ones they are put on',
  },
  visits: { label: 'Visits', description: 'Log site and measurement visits on their leads' },
  proposals: { label: 'Proposals', description: 'Quotes sent to customers' },
  customers: { label: 'Customers', description: 'Customer accounts and their projects' },
  whatsapp: { label: 'WhatsApp', description: 'WhatsApp inbox' },
  projects: { label: 'Projects', description: 'Project chat, docs and team' },
  production: { label: 'Production', description: 'Production tab: stages, dates, lists' },
  todos: { label: 'To-dos', description: 'Tasks on projects' },
  complaints: { label: 'Complaints', description: 'After-sales complaints' },
  stocks: { label: 'Stocks', description: 'Inventory: products, purchase, sales, vendors. Includes all of Warehouse' },
  warehouse: { label: 'Stock and racks', description: 'What is in stock and where. No prices' },
  receipts: { label: 'Receipts', description: 'Receive goods from vendors. No prices' },
  deliveries: {
    label: 'Deliveries',
    description: 'Deliver goods to the site or customer. No prices',
  },
  moves: { label: 'Internal moves', description: 'Move stock between locations. No prices' },
  gatePass: {
    label: 'Gate pass',
    description: 'Passes for goods leaving the factory. In Factory, only the team lead uses it',
  },
  attendance: { label: 'Attendance', description: 'Check-in and the attendance board' },
  employees: { label: 'Employees', description: 'Staff accounts and roles' },
  salary: { label: 'Salary', description: 'Salary sheets and figures' },
  leave: { label: 'Leave', description: 'Asking for leave, balances, approving' },
  hrSettings: {
    label: 'HR settings',
    description: 'Salary rules, statutory values (EPF, ESI, PT), probation, pay cycle',
  },
  settings: { label: 'Settings', description: 'Company settings, templates, this matrix' },
  payments: {
    label: 'Money',
    description:
      'Project value, payment status and amounts. Off = never sees whether a customer paid',
  },
};

/** NONE: cannot open it. VIEW: can look. EDIT: can change things there. */
export const ACCESS_LEVELS = ['NONE', 'VIEW', 'EDIT'] as const;
export const accessLevelSchema = z.enum(ACCESS_LEVELS);
export type AccessLevel = z.infer<typeof accessLevelSchema>;

/** OWN: only records assigned to them (or their team). ALL: every record. */
export const ACCESS_SCOPES = ['OWN', 'ALL'] as const;
export const accessScopeSchema = z.enum(ACCESS_SCOPES);
export type AccessScope = z.infer<typeof accessScopeSchema>;

export const permissionSchema = z.object({ level: accessLevelSchema, scope: accessScopeSchema });
export type Permission = z.infer<typeof permissionSchema>;

export type PermissionRow = Record<Section, Permission>;
export type PermissionMatrix = Record<StaffRole, PermissionRow>;

export const permissionRowSchema = z.object(
  Object.fromEntries(SECTIONS.map((s) => [s, permissionSchema])) as Record<
    Section,
    typeof permissionSchema
  >,
);
export const permissionOverridesSchema = permissionRowSchema.partial().strict();
export type PermissionOverrides = z.infer<typeof permissionOverridesSchema>;
export const permissionMatrixSchema = z.object(
  Object.fromEntries(STAFF_ROLES.map((r) => [r, permissionRowSchema])) as Record<
    StaffRole,
    typeof permissionRowSchema
  >,
);

const NONE: Permission = { level: 'NONE', scope: 'OWN' };
const own = (level: AccessLevel): Permission => ({ level, scope: 'OWN' });
const all = (level: AccessLevel): Permission => ({ level, scope: 'ALL' });

const row = (grants: Partial<PermissionRow>): PermissionRow =>
  Object.fromEntries(SECTIONS.map((s) => [s, grants[s] ?? NONE])) as PermissionRow;

/** Work on projects: chat, to-dos, complaints, the production tab. Records are their own projects. */
const PROJECT_WORK: Partial<PermissionRow> = {
  projects: own('EDIT'),
  production: own('EDIT'),
  todos: own('EDIT'),
  complaints: own('EDIT'),
  attendance: own('VIEW'),
  leave: own('EDIT'),
};

/**
 * Anyone can be put on a lead, so they need to open the ones they are on. View only: changing a
 * lead stays with the teams that have Edit.
 */
const ON_A_LEAD: Partial<PermissionRow> = { leads: own('VIEW') };

/** What a team gets until the Admin changes it. Admin is always everything. */
export const DEFAULT_MATRIX: PermissionMatrix = {
  ADMIN: row(Object.fromEntries(SECTIONS.map((s) => [s, all('EDIT')]))),
  HR: row({
    dashboard: all('VIEW'),
    attendance: all('EDIT'),
    employees: all('EDIT'),
    salary: all('EDIT'),
    leave: all('EDIT'),
    hrSettings: all('EDIT'),
  }),
  SALES: row({
    ...PROJECT_WORK,
    leads: own('EDIT'),
    visits: own('EDIT'),
    proposals: own('EDIT'),
    customers: own('EDIT'),
    whatsapp: own('EDIT'),
    payments: own('VIEW'),
  }),
  DESIGNER: row({ ...PROJECT_WORK, leads: own('EDIT'), visits: own('EDIT') }),
  TECHNICIAN: row({ ...PROJECT_WORK, ...ON_A_LEAD, visits: own('EDIT') }),
  OFFICE: row({
    ...PROJECT_WORK,
    leads: all('EDIT'),
    customers: own('EDIT'),
    complaints: all('EDIT'),
    stocks: all('EDIT'),
    warehouse: all('EDIT'),
    receipts: all('EDIT'),
    deliveries: all('EDIT'),
    moves: all('EDIT'),
  }),
  ESTIMATION: row({ ...PROJECT_WORK, leads: own('EDIT'), visits: own('EDIT') }),
  MEASUREMENT: row({ ...PROJECT_WORK, leads: own('EDIT'), visits: own('EDIT') }),
  PRODUCTION: row({ ...PROJECT_WORK, ...ON_A_LEAD }),
  // Goods land at the factory too, so it can receive them when Back office is not there.
  WORKER: row({}),
  FACTORY: row({
    ...PROJECT_WORK,
    ...ON_A_LEAD,
    warehouse: all('VIEW'),
    receipts: all('EDIT'),
    moves: all('EDIT'),
    gatePass: all('EDIT'),
  }),
  ACCOUNTS: row({ ...PROJECT_WORK, ...ON_A_LEAD, customers: all('VIEW'), payments: all('EDIT') }),
  DISPATCH: row({
    ...PROJECT_WORK,
    ...ON_A_LEAD,
    warehouse: all('VIEW'),
    deliveries: all('EDIT'),
    gatePass: all('VIEW'),
  }),
  INSTALLATION: row({ ...PROJECT_WORK, ...ON_A_LEAD }),
  PROJECT_ENGINEER: row({ ...PROJECT_WORK, ...ON_A_LEAD, visits: own('EDIT') }),
  INVENTORY_MANAGER: row({
    ...ON_A_LEAD,
    stocks: all('EDIT'),
    warehouse: all('EDIT'),
    receipts: all('EDIT'),
    deliveries: all('EDIT'),
    moves: all('EDIT'),
    gatePass: all('EDIT'),
  }),
};

/** What `role` has on `section` in `matrix`. Admin always everything; a customer never (staff UI). */
export function permissionOf(
  matrix: PermissionMatrix,
  role: RoleName,
  section: Section,
): Permission {
  if (role === 'ADMIN') return { level: 'EDIT', scope: 'ALL' };
  if (role === 'CUSTOMER') return NONE;
  return matrix[role]?.[section] ?? NONE;
}

export const atLeast = (have: AccessLevel, need: AccessLevel): boolean =>
  ACCESS_LEVELS.indexOf(have) >= ACCESS_LEVELS.indexOf(need);

/** The matrix as the Admin screen gets it, with who changed it last. */
export const accessMatrixSchema = z.object({
  matrix: permissionMatrixSchema,
  updatedAt: z.string().nullable(),
  updatedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type AccessMatrixDto = z.infer<typeof accessMatrixSchema>;

export const saveAccessMatrixBodySchema = z.object({ matrix: permissionMatrixSchema });
export type SaveAccessMatrixBodyDto = z.infer<typeof saveAccessMatrixBodySchema>;

/** The caller's own row: drives their menu. */
export const myPermissionsSchema = permissionRowSchema;
export type MyPermissionsDto = PermissionRow;
