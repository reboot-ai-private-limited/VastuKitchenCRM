import { dashboardQuerySchema } from '@vastu/contracts';
import type { DashboardPublicContract } from '@/modules/dashboard/dashboard.public.js';
import { z } from 'zod';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import { addDays, atLocalTime } from '@/shared/time/businessDate.js';
import { reportTime } from '../services/reportTime.js';
import { can, hidesMoney } from '@/shared/access/permissions.js';
import type { ToolRegistry } from '../services/toolRegistry.js';

const strictDashboardArgsSchema = dashboardQuerySchema
  .extend({ staffName: z.string().trim().min(1).max(160).optional() })
  .strict();

export function registerReportingTools(
  registry: ToolRegistry,
  deps: {
    dashboard: DashboardPublicContract;
    leads?: Pick<LeadsPublicContract, 'recentStaffActions' | 'dailyWork'>;
    timeZone?: string;
  },
): void {
  const timeZone = deps.timeZone ?? 'Asia/Kolkata';
  const { local, attendance } = reportTime(timeZone);
  registry.register({
    name: 'reporting_dashboard_overview',
    description:
      'Read company dashboard overview (lead funnel counts, active design/site projects, pending complaints, staff attendance, per-staff activity, and overdue attention items) for an optional YYYY-MM-DD date range (maximum 31 days inclusive). Use hr_attendance_latest for last present or punch queries. Supply staffName for individual reports with recent lead actions and local attendance times.',
    section: 'dashboard',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        staffName: {
          type: 'string',
          description: 'Employee name for an individual activity report.',
        },
        from: { type: 'string', description: 'Optional start date (YYYY-MM-DD).' },
        to: { type: 'string', description: 'Optional end date (YYYY-MM-DD).' },
      },
      additionalProperties: false,
    },
    schema: strictDashboardArgsSchema,
    execute: async (args, ctx) => {
      const { staffName, ...query } = args;
      const overview = await deps.dashboard.getOverview({ role: ctx.actor.role }, query);
      const { from, to } = overview.range;
      const name = staffName?.toLowerCase();
      const exact = overview.people?.filter((p) => p.name.trim().toLowerCase() === name);
      const people = !name
        ? overview.people
        : exact?.length
          ? exact
          : (overview.people?.filter((p) => p.name.toLowerCase().includes(name)) ?? null);
      const person = name && people?.length === 1 ? people[0] : null;
      let detail = null;
      if (
        person?.activity &&
        deps.leads &&
        ctx.actor.role === 'ADMIN' &&
        can(ctx.actor.role, 'leads', 'VIEW')
      ) {
        const start = atLocalTime(timeZone, from, '00:00');
        const end = atLocalTime(timeZone, addDays(to, 1), '00:00');
        const [actions, work] = await Promise.allSettled([
          deps.leads.recentStaffActions(ctx.actor, person.userId, start, end),
          deps.leads.dailyWork(start, end),
        ]);
        const counts =
          work.status === 'fulfilled' ? work.value.find((w) => w.userId === person.userId) : null;
        detail = {
          recentLeadActions:
            actions.status === 'fulfilled'
              ? actions.value.map(({ at, ...action }) => ({
                  ...action,
                  atLocal: local(at.toISOString()),
                }))
              : null,
          recordedWork:
            work.status === 'fulfilled'
              ? {
                  visits: counts?.visits ?? 0,
                  designs: counts?.designs ?? 0,
                  estimates: counts?.estimates ?? 0,
                  brochuresSent: counts?.brochuresSent ?? 0,
                }
              : null,
        };
      }
      const reportPeople =
        people?.map((p) => {
          const { firstAt, lastAt, ...activity } = p.activity ?? {};
          return {
            ...p,
            target: hidesMoney(ctx.actor.role) ? null : p.target,
            attendance: !p.attendance
              ? null
              : from === to
                ? attendance(p.attendance)
                : { daysPresent: p.attendance.daysPresent },
            activity: p.activity
              ? {
                  ...activity,
                  firstActivityLocal: local(firstAt ?? null),
                  lastActivityLocal: local(lastAt ?? null),
                }
              : null,
            ...detail,
          };
        }) ?? null;
      return {
        summary: `Loaded dashboard overview (${overview.range.from} to ${overview.range.to})`,
        data: {
          ...(name ? { range: overview.range, errors: overview.errors, staffName } : overview),
          timeZone,
          people: reportPeople,
        },
      };
    },
  });
}
