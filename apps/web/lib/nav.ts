import {
  BarChart3,
  BadgeCheck,
  CalendarCheck,
  Plane,
  ReceiptText,
  SlidersHorizontal,
  LayoutGrid,
  Timer,
  ScrollText,
  Wallet,
  BookOpen,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Contact,
  LifeBuoy,
  MessageCircle,
  ListChecks,
  Settings,
  Users,
  Warehouse,
  Package,
  PackageCheck,
  PackageOpen,
  ShoppingCart,
  Receipt,
  ArrowLeftRight,
  Database,
  Truck,
  Ticket,
  Smartphone,
  type LucideIcon,
  Ruler,
} from 'lucide-react';
import type { PermissionRow, RoleName, Section } from '@vastu/contracts';
import { canOpenHrTab, HR_TABS } from './hr-nav';

/** Sidebar sections, in display order. 'Overview' has no heading. */
export const NAV_GROUPS = ['Overview', 'Sales', 'Operations', 'Warehouse', 'Inventory', 'HR', 'Admin'] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  roles: readonly RoleName[];
  group: NavGroup;
  /** Own-data page: anyone with access opens it; otherwise it needs access to everyone's records. */
  selfService?: boolean;
}

/** The Warehouse module: goods in, out and between racks. Its own section, or Stocks. */
const WAREHOUSE_ITEMS: NavItem[] = ([
  { href: '/warehouse/stock', label: 'Stock', icon: Warehouse, roles: ['ADMIN', 'OFFICE', 'FACTORY', 'DISPATCH'] },
  { href: '/warehouse/cut-pieces', label: 'Cut pieces', icon: Ruler, roles: ['ADMIN', 'OFFICE', 'FACTORY', 'DISPATCH'] },
  { href: '/warehouse/receipts', label: 'Receipts', icon: PackageCheck, roles: ['ADMIN', 'OFFICE', 'FACTORY'] },
  { href: '/warehouse/deliveries', label: 'Deliveries', icon: PackageOpen, roles: ['ADMIN', 'OFFICE', 'DISPATCH'] },
  { href: '/warehouse/moves', label: 'Internal moves', icon: ArrowLeftRight, roles: ['ADMIN', 'OFFICE', 'FACTORY'] },
  { href: '/warehouse/racks', label: 'Racks', icon: LayoutGrid, roles: ['ADMIN', 'OFFICE', 'FACTORY', 'DISPATCH'] },
] satisfies Omit<NavItem, 'group'>[]).map((i) => ({ ...i, group: 'Warehouse' as const }));

/** The Inventory module: one sidebar page each, all under the `stocks` section. */
const INVENTORY_ITEMS: NavItem[] = [
  { href: '/inventory/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/inventory/products', label: 'Products', icon: Package },
  { href: '/inventory/cut-pieces', label: 'Cut pieces', icon: Ruler },
  { href: '/inventory/purchase', label: 'Purchase', icon: ShoppingCart },
  { href: '/inventory/sales', label: 'Sales', icon: Receipt },
  { href: '/inventory/vendors', label: 'Vendors', icon: Truck },
  { href: '/inventory/masters', label: 'Masters', icon: Database },
].map((i) => ({ ...i, roles: ['ADMIN', 'OFFICE'] as const, group: 'Inventory' as const }));

/** The operations departments (production → installation). */
const OPS_DEPTS: readonly RoleName[] = [
  'PRODUCTION',
  'FACTORY',
  'DISPATCH',
  'ACCOUNTS',
  'INSTALLATION',
];
/** Everyone who works on projects (all staff but HR). Production lives inside each project. */
const PROJECT_STAFF: readonly RoleName[] = [
  'ADMIN',
  'SALES',
  'DESIGNER',
  'TECHNICIAN',
  'OFFICE',
  'ESTIMATION',
  'MEASUREMENT',
  ...OPS_DEPTS,
];
const STAFF_EXCEPT_HR = PROJECT_STAFF;
const ALL_STAFF: readonly RoleName[] = ['HR', ...PROJECT_STAFF];

const HR_ICONS: Record<string, LucideIcon> = {
  '/hr/overview': LayoutGrid,
  '/hr/employees': Users,
  '/hr/attendance': CalendarCheck,
  '/hr/leave': Plane,
  '/hr/overtime': Timer,
  '/hr/documents': ScrollText,
  '/hr/reports': FileText,
  '/hr/payroll': Wallet,
  '/hr/payslips': ReceiptText,
  '/hr/expenses': Receipt,
  '/hr/masters': SlidersHorizontal,
};

/** HR's pages sit directly under the HR heading; the list itself lives in lib/hr-nav.ts. */
const HR_ITEMS: NavItem[] = HR_TABS.map((t) => ({
  href: t.href,
  label: t.label,
  icon: HR_ICONS[t.href] ?? BadgeCheck,
  roles: t.selfService ? ALL_STAFF : ['ADMIN', 'HR'],
  group: 'HR',
  selfService: t.selfService,
}));

/** What each role sees in the sidebar (docs/05-design/layout-and-navigation.md). Cosmetic only: the API enforces access. */
export const NAV: readonly NavItem[] = [
  {
    href: '/',
    label: 'Dashboard',
    icon: LayoutDashboard,
    roles: ['ADMIN', 'HR'],
    group: 'Overview',
  },
  {
    href: '/leads',
    label: 'Leads',
    icon: Users,
    roles: ['ADMIN', 'SALES', 'DESIGNER', 'OFFICE', 'ESTIMATION', 'MEASUREMENT'],
    group: 'Sales',
  },
  {
    href: '/brochures',
    label: 'Brochures',
    icon: BookOpen,
    roles: ['ADMIN', 'SALES'],
    group: 'Sales',
  },
  {
    href: '/proposals',
    label: 'Proposals',
    icon: FileText,
    roles: ['ADMIN', 'SALES'],
    group: 'Sales',
  },
  {
    href: '/customers',
    label: 'Customers',
    icon: Contact,
    roles: ['ADMIN', 'SALES', 'OFFICE', 'ACCOUNTS'],
    group: 'Sales',
  },
  {
    href: '/whatsapp',
    label: 'WhatsApp',
    icon: MessageCircle,
    roles: ['ADMIN', 'SALES'],
    group: 'Sales',
  },
  {
    href: '/projects',
    label: 'Projects',
    icon: FolderKanban,
    roles: [...PROJECT_STAFF, 'CUSTOMER'],
    group: 'Operations',
  },
  {
    href: '/todos',
    label: 'To-dos',
    icon: ListChecks,
    roles: STAFF_EXCEPT_HR,
    group: 'Operations',
  },
  {
    href: '/complaints',
    label: 'Complaints',
    icon: LifeBuoy,
    roles: [...PROJECT_STAFF, 'CUSTOMER'],
    group: 'Operations',
  },
  {
    href: '/gate-passes',
    label: 'Gate pass',
    icon: Ticket,
    roles: ['ADMIN', 'FACTORY', 'DISPATCH'],
    group: 'Operations',
  },
  ...WAREHOUSE_ITEMS,
  ...INVENTORY_ITEMS,
  ...HR_ITEMS,
  {
    href: '/sign-ins',
    label: 'App access',
    icon: Smartphone,
    roles: ['ADMIN', 'OFFICE', 'HR'],
    group: 'Admin',
  },
  { href: '/settings', label: 'Settings', icon: Settings, roles: ['ADMIN'], group: 'Admin' },
  {
    href: '/agent-usage',
    label: 'Agent evaluation',
    icon: SlidersHorizontal,
    roles: ['ADMIN'],
    group: 'Admin',
  },
];

/** Which section of the roles & permissions matrix each page belongs to. */
const SECTION_OF: Record<string, Section | readonly Section[]> = {
  '/': 'dashboard',
  '/leads': 'leads',
  '/brochures': 'proposals',
  '/proposals': 'proposals',
  '/customers': 'customers',
  '/whatsapp': 'whatsapp',
  '/projects': 'projects',
  '/todos': 'todos',
  '/complaints': 'complaints',
  '/gate-passes': 'gatePass',
  '/warehouse/stock': ['warehouse', 'stocks'],
  '/warehouse/damaged': ['warehouse', 'stocks'],
  '/warehouse/racks': ['warehouse', 'stocks'],
  '/warehouse/cut-pieces': ['warehouse', 'stocks'],
  '/warehouse/receipts': ['receipts', 'stocks'],
  '/warehouse/deliveries': ['deliveries', 'stocks'],
  '/warehouse/moves': ['moves', 'stocks'],
  '/inventory/analytics': 'stocks',
  '/inventory/products': 'stocks',
  '/inventory/cut-pieces': 'stocks',
  '/inventory/purchase': 'stocks',
  '/inventory/sales': 'stocks',
  '/inventory/vendors': 'stocks',
  '/inventory/masters': 'stocks',
  ...Object.fromEntries(HR_TABS.map((t) => [t.href, t.section])),
  '/settings': 'settings',
};

/** A team that may only open the leads it is put on (view, their own), and is not a leads team. */
export const isOwnLeadsOnly = (role: RoleName, perms: PermissionRow): boolean =>
  perms.leads.level === 'VIEW' &&
  perms.leads.scope === 'OWN' &&
  !NAV.find((n) => n.href === '/leads')?.roles.includes(role);

/**
 * The menu for `role`. With the caller's permissions (their matrix row), a page shows when its
 * section is not NONE; without them (still loading) the built-in defaults apply. A customer's menu
 * is fixed (they are not in the staff matrix).
 */
export const navFor = (
  role: RoleName,
  perms?: PermissionRow | null,
  isLead?: boolean,
  /** Is the person on at least one lead? Decides "My leads" for teams that only view leads. */
  onALead = false,
): NavItem[] =>
  NAV.filter((i) => {
    if (role === 'WORKER') return false;
    // In Factory, gate passes are the team lead's job.
    if (i.href === '/gate-passes' && role === 'FACTORY' && isLead === false) return false;
    if (i.href === '/agent-usage' && process.env.NODE_ENV !== 'development') return false;
    if (role === 'CUSTOMER' || !perms) return i.roles.includes(role);
    if (role === 'ADMIN') return true;
    const hr = HR_TABS.find((t) => t.href === i.href);
    if (hr) return canOpenHrTab(hr, role, perms);
    const section = SECTION_OF[i.href];
    if (!section) return i.roles.includes(role);
    // View-only on Leads means "the ones I am put on": reached from the alert, not a menu page.
    if (i.href === '/leads' && isOwnLeadsOnly(role, perms)) return onALead;
    return (typeof section === 'string' ? [section] : section).some((x) => (perms[x]?.level ?? 'NONE') !== 'NONE');
  }).map((i) =>
    i.href === '/leads' && perms && isOwnLeadsOnly(role, perms) ? { ...i, label: 'My leads' } : i,
  );

/** Where each role lands after signing in. */
export function landingFor(role: RoleName): string {
  switch (role) {
    case 'ADMIN':
    case 'HR': // the dashboard IS HR's attendance overview
      return '/';
    case 'SALES':
    case 'ESTIMATION':
    case 'MEASUREMENT':
      return '/leads';
    case 'TECHNICIAN':
      return '/complaints';
    default:
      return '/projects'; // designer, office, customer
  }
}

/** Is `href` the page the user is on (the dashboard only matches exactly)? */
export const isActive = (href: string, pathname: string): boolean =>
  href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
