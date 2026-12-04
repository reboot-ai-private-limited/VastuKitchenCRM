import { dashboardQuerySchema } from '@vastu/contracts';
import type { DashboardPublicContract } from '@/modules/dashboard/dashboard.public.js';
import { hidesMoney } from '@/shared/access/permissions.js';
import type { ToolRegistry } from '../services/toolRegistry.js';

const strictDashboardArgsSchema = dashboardQuerySchema.strict();

export function registerReportingTools(
  registry: ToolRegistry,
  deps: { dashboard: DashboardPublicContract },
): void {
  registry.register({
    name: 'reporting_dashboard_overview',
    description:
      'Read company dashboard overview (lead funnel counts, active design/site projects, pending complaints, staff attendance, per-staff activity, and overdue attention items) for an optional YYYY-MM-DD date range.',
    section: 'dashboard',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Optional start date (YYYY-MM-DD).' },
        to: { type: 'string', description: 'Optional end date (YYYY-MM-DD).' },
      },
      additionalProperties: false,
    },
    schema: strictDashboardArgsSchema,
    execute: async (args, ctx) => {
      const overview = await deps.dashboard.getOverview({ role: ctx.actor.role }, args);
      const redacted =
        hidesMoney(ctx.actor.role) && overview.people
          ? {
              ...overview,
              people: overview.people.map((p) => ({ ...p, target: null })),
            }
          : overview;

      return {
        summary: `Loaded dashboard overview (${overview.range.from} to ${overview.range.to})`,
        data: redacted,
      };
    },
  });
}
