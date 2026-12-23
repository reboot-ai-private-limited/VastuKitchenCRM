import type { PermissionRow, RoleName, Section } from '@vastu/contracts';

/** The tabs inside the HR area, in order. `section` is the roles & permissions section that gates it. */
export interface HrTab {
  href: string;
  label: string;
  section: Section;
  /** Staff without the HR role still see these (their own data). */
  selfService?: boolean;
}

// Documents and Reports are added with their screens (roadmap step 7).
export const HR_TABS: readonly HrTab[] = [
  { href: '/hr/overview', label: 'Overview', section: 'employees' },
  { href: '/hr/employees', label: 'Employees', section: 'employees' },
  { href: '/hr/attendance', label: 'Attendance', section: 'attendance', selfService: true },
  { href: '/hr/leave', label: 'Leave', section: 'leave', selfService: true },
  { href: '/hr/overtime', label: 'Overtime', section: 'attendance' },
  { href: '/hr/payroll', label: 'Payroll', section: 'salary' },
  { href: '/hr/payslips', label: 'Payslips', section: 'attendance', selfService: true },
  { href: '/hr/expenses', label: 'Expenses', section: 'attendance', selfService: true },
  { href: '/hr/documents', label: 'HR Documents', section: 'employees' },
  { href: '/hr/reports', label: 'Reports', section: 'employees' },
  { href: '/hr/masters', label: 'HR Masters', section: 'hrSettings' },
];

/** May `role` open this page? Own-data pages open for anyone with access; the rest need access to everyone's records. */
export function canOpenHrTab(t: HrTab, role: RoleName, perms?: PermissionRow | null): boolean {
  if (role === 'CUSTOMER') return false;
  if (role === 'ADMIN') return true;
  if (!perms) return !!t.selfService;
  const p = perms[t.section];
  return p.level !== 'NONE' && (!!t.selfService || p.scope === 'ALL');
}

/** The pages a role may see; without permissions loaded yet, Admin sees all and others only self-service. */
export const hrTabsFor = (role: RoleName, perms?: PermissionRow | null): HrTab[] =>
  HR_TABS.filter((t) => canOpenHrTab(t, role, perms));

/** Where /hr lands for a role: the overview for HR, else the first tab they can open. */
export const hrLanding = (tabs: readonly HrTab[]): string => tabs[0]?.href ?? '/';
