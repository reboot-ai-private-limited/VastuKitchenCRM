import type { Feather } from '@expo/vector-icons';
import type { Href } from 'expo-router';
import type { RoleName, StaffRole } from '@vastu/contracts';
import type { Tone } from './theme';

export type StaffTabKey =
  'home' | 'projects' | 'leads' | 'customers' | 'todos' | 'complaints' | 'team' | 'alerts';

export type MoreItem = {
  key: string;
  title: string;
  subtitle?: string;
  icon: keyof typeof Feather.glyphMap;
  tone: Tone;
  href: Href;
};

export type MoreGroup = {
  key: string;
  title: string;
  items: MoreItem[];
};

export const ROLE_LABEL: Record<RoleName, string> = {
  ADMIN: 'Admin',
  HR: 'HR',
  SALES: 'Sales',
  DESIGNER: 'Designer',
  TECHNICIAN: 'Technician',
  OFFICE: 'Back office / Purchase',
  ESTIMATION: 'Estimation',
  MEASUREMENT: 'Measurement',
  PRODUCTION: 'Production',
  WORKER: 'Worker',
  FACTORY: 'Factory GM',
  DISPATCH: 'Dispatch',
  ACCOUNTS: 'Accounts',
  INSTALLATION: 'Installation',
  PROJECT_ENGINEER: 'Project Engineer',
  INVENTORY_MANAGER: 'Inventory Manager',
  CUSTOMER: 'Customer',
};

/** Home tab label per staff role (01-personas-and-navigation.md §1). */
export const HOME_TAB_META: Record<
  StaffRole,
  { title: string; icon: keyof typeof Feather.glyphMap }
> = {
  ADMIN: { title: 'Home', icon: 'home' },
  HR: { title: 'Board', icon: 'calendar' },
  SALES: { title: 'Today', icon: 'sun' },
  DESIGNER: { title: 'Today', icon: 'sun' },
  TECHNICIAN: { title: 'Today', icon: 'sun' },
  OFFICE: { title: 'Today', icon: 'sun' },
  ESTIMATION: { title: 'Today', icon: 'sun' },
  MEASUREMENT: { title: 'Today', icon: 'sun' },
  PRODUCTION: { title: 'Today', icon: 'sun' },
  WORKER: { title: 'Today', icon: 'sun' },
  FACTORY: { title: 'Today', icon: 'sun' },
  DISPATCH: { title: 'Today', icon: 'sun' },
  ACCOUNTS: { title: 'Today', icon: 'sun' },
  INSTALLATION: { title: 'Today', icon: 'sun' },
  PROJECT_ENGINEER: { title: 'Today', icon: 'sun' },
  INVENTORY_MANAGER: { title: 'Today', icon: 'sun' },
};

export function isStaffRole(role: RoleName): role is StaffRole {
  return role !== 'CUSTOMER';
}

export function landingHrefForRole(role: RoleName): Href {
  return (role === 'CUSTOMER' ? '/project' : '/home') as Href;
}

export const ITEM_CATALOG = {
  proposals: {
    key: 'proposals',
    title: 'Proposals',
    icon: 'file-text',
    tone: 'neutral',
    href: '/proposals' as Href,
  },
  customers: {
    key: 'customers',
    title: 'Customers',
    icon: 'users',
    tone: 'neutral',
    href: '/customers' as Href,
  },
  projects: {
    key: 'projects',
    title: 'Projects',
    icon: 'layers',
    tone: 'neutral',
    href: '/projects' as Href,
  },
  leads: {
    key: 'leads',
    title: 'Leads',
    icon: 'phone-call',
    tone: 'neutral',
    href: '/leads' as Href,
  },
  todos: {
    key: 'todos',
    title: 'To-dos',
    icon: 'check-square',
    tone: 'neutral',
    href: '/todos' as Href,
  },
  complaints: {
    key: 'complaints',
    title: 'Complaints',
    icon: 'alert-circle',
    tone: 'neutral',
    href: '/complaints' as Href,
  },
  attendanceBoard: {
    key: 'attendance-board',
    title: 'Attendance board',
    subtitle: 'Team check-ins and absences',
    icon: 'calendar',
    tone: 'neutral',
    href: '/attendance/board' as Href,
  },
  myAttendance: {
    key: 'my-attendance',
    title: 'My attendance',
    subtitle: 'Your check-ins and monthly log',
    icon: 'map-pin',
    tone: 'neutral',
    href: '/attendance' as Href,
  },
  team: {
    key: 'team',
    title: 'Team',
    icon: 'briefcase',
    tone: 'neutral',
    href: '/team' as Href,
  },
  myLeave: {
    key: 'my-leave',
    title: 'Leave',
    subtitle: 'Balances, apply, holidays',
    icon: 'sun',
    tone: 'neutral',
    href: '/hr/leave' as Href,
  },
  payslips: {
    key: 'payslips',
    title: 'Payslips',
    subtitle: 'Your monthly salary slips',
    icon: 'credit-card',
    tone: 'neutral',
    href: '/hr/payslips' as Href,
  },
  myExpenses: {
    key: 'my-expenses',
    title: 'Expenses',
    subtitle: 'Claim what you spent, approve claims',
    icon: 'file-text',
    tone: 'neutral',
    href: '/hr/expenses' as Href,
  },
  approvals: {
    key: 'hr-approvals',
    title: 'Approvals',
    subtitle: 'Leave, corrections and expenses',
    icon: 'check-circle',
    tone: 'neutral',
    href: '/hr/approvals' as Href,
  },
  warehouse: {
    key: 'warehouse',
    title: 'Warehouse',
    subtitle: 'Receive goods, send goods out',
    icon: 'truck',
    tone: 'neutral',
    href: '/warehouse' as Href,
  },
  gatePass: {
    key: 'gatePass',
    title: 'Gate pass',
    subtitle: 'What is leaving the factory',
    icon: 'log-out',
    tone: 'neutral',
    href: '/gate-pass' as Href,
  },
  whatsapp: {
    key: 'whatsapp',
    title: 'WhatsApp',
    subtitle: 'Customer chats',
    icon: 'message-circle',
    tone: 'neutral',
    href: '/whatsapp' as Href,
  },
  stock: {
    key: 'stock',
    title: 'Stock',
    subtitle: 'Store quantities, stock in and out',
    icon: 'package',
    tone: 'neutral',
    href: '/stock' as Href,
  },
} satisfies Record<string, MoreItem>;

/** The HR self-service items the person may open (see `hrAccess`). Omitted: none. */
export type HrMenuAccess = { leave: boolean; payslips: boolean; approvals: boolean };
