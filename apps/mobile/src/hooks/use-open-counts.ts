/** How many projects and leads are still open, for the bottom bar. Only what the person can see. */
import { useQuery } from '@tanstack/react-query';
import { listLeads } from '@/lib/api/endpoints/leads';
import { listProjects } from '@/lib/api/endpoints/projects';
import { isStaffRole, primaryTabs } from '@/constants/roles';
import { useSession } from '@/lib/auth/session';

const EVERY_MINUTE = { refetchInterval: 60_000, retry: false } as const;

export function useOpenCounts(projects: boolean, leads: boolean) {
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
    queryKey: ['leads', 'open-count'],
    // Open: not lost, won or bad data.
    queryFn: async ({ signal }) => {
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

/** The signed-in staff member's bottom bar, and the counts it shows. */
export function useStaffTabs() {
  const { user } = useSession();
  const role = user && isStaffRole(user.role) ? user.role : 'ADMIN';
  // HR has its own bar; everyone else may be on a lead.
  const counts = useOpenCounts(role !== 'HR', role !== 'HR');
  return { role, tabs: primaryTabs(role, counts.leads ?? 0), counts };
}
