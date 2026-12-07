import type { Feather } from '@expo/vector-icons';
import type { Href } from 'expo-router';
import type { RoleName, StaffRole, UserDto } from '@vastu/contracts';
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
  TECHNICIAN: 'Field executive',
  OFFICE: 'Back office / Purchase',
  ESTIMATION: 'Estimation',
  MEASUREMENT: 'Measurement',
  PRODUCTION: 'Production',
  FACTORY: 'Factory GM',
  DISPATCH: 'Dispatch',
  ACCOUNTS: 'Accounts',
  INSTALLATION: 'Installation',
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
  FACTORY: { title: 'Today', icon: 'sun' },
  DISPATCH: { title: 'Today', icon: 'sun' },
  ACCOUNTS: { title: 'Today', icon: 'sun' },
  INSTALLATION: { title: 'Today', icon: 'sun' },
};

/** Primary bottom tabs per staff role (max 4; 'More' is added as slot 5). */
export const STAFF_PRIMARY_TABS: Record<StaffRole, StaffTabKey[]> = {
  ADMIN: ['home', 'projects', 'leads', 'alerts'],
  HR: ['home', 'team', 'alerts'],
  SALES: ['home', 'leads', 'projects', 'alerts'],
  DESIGNER: ['home', 'projects', 'todos', 'alerts'],
  TECHNICIAN: ['home', 'projects', 'complaints', 'alerts'],
  OFFICE: ['home', 'leads', 'customers', 'alerts'],
  ESTIMATION: ['home', 'leads', 'todos', 'alerts'],
  MEASUREMENT: ['home', 'leads', 'projects', 'alerts'],
  PRODUCTION: ['home', 'projects', 'todos', 'alerts'],
  FACTORY: ['home', 'projects', 'todos', 'alerts'],
  DISPATCH: ['home', 'projects', 'todos', 'alerts'],
  ACCOUNTS: ['home', 'projects', 'todos', 'alerts'],
  INSTALLATION: ['home', 'projects', 'complaints', 'alerts'],
};

// The server can gain a role before an installed app knows it, so never index these directly.
export const primaryTabsForRole = (role: string): StaffTabKey[] =>
  (STAFF_PRIMARY_TABS as Partial<Record<string, StaffTabKey[]>>)[role] ?? ['home', 'alerts'];

export const homeTabForRole = (role: string): (typeof HOME_TAB_META)[StaffRole] =>
  (HOME_TAB_META as Partial<typeof HOME_TAB_META> as Record<string, (typeof HOME_TAB_META)[StaffRole] | undefined>)[
    role
  ] ?? { title: 'Home', icon: 'home' };

export function isStaffRole(role: RoleName): role is StaffRole {
  return role !== 'CUSTOMER';
}

export function landingHrefForRole(role: RoleName): Href {
  return (role === 'CUSTOMER' ? '/project' : '/home') as Href;
}

const ITEM_CATALOG = {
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
  approvals: {
    key: 'hr-approvals',
    title: 'Approvals',
    subtitle: 'Leave and attendance corrections',
    icon: 'check-circle',
    tone: 'neutral',
    href: '/hr/approvals' as Href,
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

/** Grouped "In More" destinations per staff persona (profile is accessed via the top account card). */
export function moreGroupsForUser(
  user: UserDto | null,
  hr?: HrMenuAccess,
  stock = false,
): MoreGroup[] {
  if (!user || !isStaffRole(user.role)) return [];
  const hasAttendance = user.attendanceType !== null;
  const work: MoreItem[] = [];
  const people: MoreItem[] = [];

  switch (user.role) {
    case 'ADMIN':
      work.push(
        ITEM_CATALOG.proposals,
        ITEM_CATALOG.customers,
        ITEM_CATALOG.todos,
        ITEM_CATALOG.complaints,
      );
      people.push(ITEM_CATALOG.attendanceBoard, ITEM_CATALOG.team);
      break;
    case 'HR':
      break;
    case 'SALES':
      work.push(
        ITEM_CATALOG.proposals,
        ITEM_CATALOG.customers,
        ITEM_CATALOG.todos,
        ITEM_CATALOG.complaints,
      );
      break;
    case 'DESIGNER':
      work.push(ITEM_CATALOG.leads, ITEM_CATALOG.complaints);
      break;
    case 'TECHNICIAN':
      work.push(ITEM_CATALOG.todos);
      break;
    case 'OFFICE':
      work.push(ITEM_CATALOG.projects, ITEM_CATALOG.todos, ITEM_CATALOG.complaints);
      break;
    case 'ESTIMATION':
      work.push(
        ITEM_CATALOG.projects,
        ITEM_CATALOG.leads,
        ITEM_CATALOG.todos,
        ITEM_CATALOG.complaints,
      );
      break;
    case 'MEASUREMENT':
      work.push(ITEM_CATALOG.todos, ITEM_CATALOG.complaints);
      break;
    case 'PRODUCTION':
    case 'FACTORY':
    case 'DISPATCH':
    case 'ACCOUNTS':
    case 'INSTALLATION':
      work.push(ITEM_CATALOG.projects, ITEM_CATALOG.todos, ITEM_CATALOG.complaints);
      break;
  }

  // By permission, not role: the Admin decides who sees Stock.
  if (stock) work.push(ITEM_CATALOG.stock);

  if (hasAttendance) {
    people.push(ITEM_CATALOG.myAttendance);
  }

  // HR self-service, as on the web's HR menu: own leave and payslips, and approvals for leads/HR.
  const hrItems: MoreItem[] = [];
  if (hr?.leave) hrItems.push(ITEM_CATALOG.myLeave);
  if (hr?.payslips) hrItems.push(ITEM_CATALOG.payslips);
  if (hr?.approvals) hrItems.push(ITEM_CATALOG.approvals);

  const groups: MoreGroup[] = [];
  if (work.length > 0) groups.push({ key: 'work', title: 'Work', items: work });
  if (people.length > 0) groups.push({ key: 'people', title: 'People', items: people });
  if (hrItems.length > 0) groups.push({ key: 'hr', title: 'HR', items: hrItems });
  return groups;
}

export function moreItemsForUser(
  user: UserDto | null,
  hr?: HrMenuAccess,
  stock = false,
): MoreItem[] {
  return moreGroupsForUser(user, hr, stock).flatMap((g) => g.items);
}
