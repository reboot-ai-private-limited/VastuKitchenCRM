/** The staff bottom bar and the More menu, worked out from the person's permissions. No React. */
import { DEFAULT_MATRIX, type PermissionRow, type StaffRole } from '@vastu/contracts';
import {
  ITEM_CATALOG,
  type HrMenuAccess,
  type MoreGroup,
  type MoreItem,
  type StaffTabKey,
} from './roles';

export interface MenuInput {
  role: StaffRole;
  isLead: boolean;
  attendanceType: string | null;
  /** The person's row of the matrix; the built-in defaults until it arrives. */
  perms?: PermissionRow | undefined;
  /** Leads still open that the person can see. */
  openLeads: number;
  hr: HrMenuAccess;
  /** May open Stock (the Stocks section). */
  stock: boolean;
  /** May receive or send goods (Warehouse). */
  warehouse?: boolean;
  /** May open gate passes. */
  gatePass?: boolean;
  /** Expense claims are on, or the person has some. */
  expenses?: boolean;
}

export interface StaffMenu {
  /** The bottom bar, in order. More is added after it. */
  tabs: StaffTabKey[];
  more: MoreGroup[];
}

/** What each team reaches for first; the bar takes the first two it may open. */
const FIRST: Record<StaffRole, readonly StaffTabKey[]> = {
  ADMIN: ['leads', 'projects'],
  HR: [],
  SALES: ['leads', 'projects'],
  DESIGNER: ['todos', 'leads', 'projects'],
  ESTIMATION: ['todos', 'leads', 'projects'],
  MEASUREMENT: ['todos', 'leads', 'projects'],
  TECHNICIAN: ['complaints', 'todos'],
  OFFICE: ['todos', 'projects'],
  PRODUCTION: ['todos', 'projects'],
  WORKER: [],
  FACTORY: ['todos', 'projects'],
  DISPATCH: ['todos', 'projects'],
  ACCOUNTS: ['todos', 'projects'],
  INSTALLATION: ['todos', 'projects'],
  PROJECT_ENGINEER: ['projects', 'todos'],
  INVENTORY_MANAGER: [],
};

type WorkKey = 'projects' | 'leads' | 'todos' | 'complaints' | 'customers';

/** Order of the work pages under More. */
const WORK: readonly WorkKey[] = ['projects', 'leads', 'todos', 'complaints', 'customers'];

const SECTION_OF: Partial<Record<StaffTabKey, keyof PermissionRow>> = {
  projects: 'projects',
  leads: 'leads',
  todos: 'todos',
  complaints: 'complaints',
  customers: 'customers',
};

/** "My leads" for a team that only views the leads it is put on; "Leads" for the teams that work them. */
export const leadsLabel = (perms: PermissionRow): string =>
  perms.leads.level === 'VIEW' && perms.leads.scope === 'OWN' ? 'My leads' : 'Leads';

export function staffMenu(input: MenuInput): StaffMenu {
  const { role } = input;
  const perms = input.perms ?? DEFAULT_MATRIX[role];
  const sees = (key: keyof PermissionRow) => perms[key].level !== 'NONE';
  const may = (tab: StaffTabKey): boolean => {
    // Field teams need the lead list even while the badge is loading.
    if (tab === 'leads')
      return (
        sees('leads') &&
        (role === 'MEASUREMENT' || role === 'DESIGNER' || role === 'SALES' || perms.leads.scope === 'ALL' || input.openLeads > 0)
      );
    const section = SECTION_OF[tab];
    return section ? sees(section) : false;
  };

  if (role === 'HR') return { tabs: ['home', 'team', 'alerts'], more: groups(input, perms, []) };

  const picked = FIRST[role].filter(may).slice(0, 2);
  return {
    tabs: ['home', ...picked, 'alerts'],
    more: groups(input, perms, picked, may),
  };
}

function groups(
  input: MenuInput,
  perms: PermissionRow,
  inBar: readonly StaffTabKey[],
  may: (tab: StaffTabKey) => boolean = () => false,
): MoreGroup[] {
  const work: MoreItem[] = WORK.filter((t) => !inBar.includes(t) && may(t)).map((t) =>
    t === 'leads' ? { ...ITEM_CATALOG.leads, title: leadsLabel(perms) } : ITEM_CATALOG[t],
  );
  if (perms.proposals.level !== 'NONE') work.push(ITEM_CATALOG.proposals);
  if (perms.whatsapp.level !== 'NONE') work.push(ITEM_CATALOG.whatsapp);
  if (input.gatePass) work.unshift(ITEM_CATALOG.gatePass);
  if (input.warehouse) work.unshift(ITEM_CATALOG.warehouse);
  if (input.stock) work.push(ITEM_CATALOG.stock);

  const people: MoreItem[] = [];
  if (input.role === 'ADMIN') people.push(ITEM_CATALOG.attendanceBoard, ITEM_CATALOG.team);
  if (input.attendanceType !== null) people.push(ITEM_CATALOG.myAttendance);

  const hr: MoreItem[] = [];
  if (input.hr.leave) hr.push(ITEM_CATALOG.myLeave);
  if (input.hr.payslips) hr.push(ITEM_CATALOG.payslips);
  if (input.expenses) hr.push(ITEM_CATALOG.myExpenses);
  if (input.hr.approvals) hr.push(ITEM_CATALOG.approvals);

  const out: MoreGroup[] = [];
  if (work.length > 0) out.push({ key: 'work', title: 'Work', items: work });
  if (people.length > 0) out.push({ key: 'people', title: 'People', items: people });
  if (hr.length > 0) out.push({ key: 'hr', title: 'HR', items: hr });
  return out;
}
