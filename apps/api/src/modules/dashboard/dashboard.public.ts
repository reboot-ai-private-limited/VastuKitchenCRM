import type { DashboardDto, DashboardQueryDto, RoleName } from '@vastu/contracts';

/** The only thing another module may import from `dashboard/`. */
export interface DashboardPublicContract {
  getOverview(actor: { role: RoleName }, query: DashboardQueryDto): Promise<DashboardDto>;
}
