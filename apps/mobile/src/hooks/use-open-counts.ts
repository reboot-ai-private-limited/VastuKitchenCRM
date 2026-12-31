/** How many projects and leads are still open, for the bottom bar. Only what the person can see. */
import { useQuery } from '@tanstack/react-query';
import { listLeads } from '@/lib/api/endpoints/leads';
import { listProjects } from '@/lib/api/endpoints/projects';
import { DEFAULT_MATRIX } from '@vastu/contracts';
import { isStaffRole } from '@/constants/roles';
import { staffMenu } from '@/constants/staff-menu';
import { useExpensesInMenu } from '@/features/hr/use-expenses';
import { useHrAccess, useMyPermissions } from '@/features/hr/use-hr';
import { useStockAccess } from '@/features/stock/use-stock';
import { gateAccess } from '@/features/gatepass/gatepass-helpers';
import { cutAccess } from '@/features/warehouse/cut-helpers';
import { warehouseAccess } from '@/features/warehouse/warehouse-helpers';
import { useSession } from '@/lib/auth/session';

const EVERY_MINUTE = { refetchInterval: 60_000, retry: false } as const;

export function useOpenCounts(projects: boolean, leads: boolean, limited: boolean) {
  const projectCount = useQuery({
    queryKey: ['projects', 'open-count'],
    queryFn: async ({ signal }) => {
      const [all, closed] = await Promise.all([
        listProjects({ page: 1, pageSize: 1 }, signal),
        listProjects({ page: 1, pageSize: 1, stage: 'CLOSED' }, signal),
      ]);
      return all.total - closed.total;
    },
    enabled: projects,
    ...EVERY_MINUTE,
  });
  const leadCount = useQuery({
    queryKey: ['leads', limited ? 'assigned-count' : 'open-count'],
    // Open: not lost, won or bad data.
    queryFn: async ({ signal }) => {
      // The contact-only lists ignore sales status filters.
      if (limited) return (await listLeads({ page: 1, pageSize: 1 }, signal)).total;
      const [notLost, won, invalid] = await Promise.all([
        listLeads({ page: 1, pageSize: 1, excludeLost: true }, signal),
        listLeads({ page: 1, pageSize: 1, status: 'WON' }, signal),
        listLeads({ page: 1, pageSize: 1, status: 'INVALID_DATA' }, signal),
      ]);
      return notLost.total - won.total - invalid.total;
    },
    enabled: leads,
    ...EVERY_MINUTE,
  });
  return { projects: projectCount.data, leads: leadCount.data };
}

/** The signed-in staff member's bottom bar and More menu, from their permissions, and the counts. */
export function useStaffTabs() {
  const { user } = useSession();
  const role = user && isStaffRole(user.role) ? user.role : 'ADMIN';
  const perms = useMyPermissions().data ?? DEFAULT_MATRIX[role];
  const hr = useHrAccess();
  const stock = useStockAccess();
  const expenses = useExpensesInMenu(!!user && isStaffRole(user.role));
  const counts = useOpenCounts(
    perms.projects.level !== 'NONE',
    perms.leads.level !== 'NONE',
    role === 'MEASUREMENT' || role === 'DESIGNER',
  );
  const menu = staffMenu({
    role,
    isLead: user?.isLead ?? false,
    attendanceType: user?.attendanceType ?? null,
    perms,
    openLeads: counts.leads ?? 0,
    hr,
    stock: stock.view,
    warehouse: warehouseAccess(perms).any || cutAccess(perms).view,
    gatePass: gateAccess(user, perms).view,
    expenses,
  });
  return { role, tabs: menu.tabs, more: menu.more, counts };
}
