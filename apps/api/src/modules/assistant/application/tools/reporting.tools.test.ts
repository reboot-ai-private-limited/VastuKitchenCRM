import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATRIX,
  LEAD_STATUSES,
  type DashboardDto,
  type LeadStatus,
  type PermissionMatrix,
} from '@vastu/contracts';
import type { DashboardPublicContract } from '@/modules/dashboard/dashboard.public.js';
import { useMatrix } from '@/shared/access/permissions.js';
import type { AiActor } from '../../domain/assistant.entities.js';
import { ToolRegistry } from '../services/toolRegistry.js';
import { FakeAssistantRepository } from '../testing/fakes.js';
import { registerReportingTools } from './reporting.tools.js';

const ADMIN: AiActor = { id: 'u_admin', role: 'ADMIN', isLead: true };
const SALES: AiActor = { id: 'u_sales', role: 'SALES', isLead: false };
const OFFICE: AiActor = { id: 'u_office', role: 'OFFICE', isLead: false };

const SAMPLE_DASHBOARD: DashboardDto = {
  range: { from: '2026-12-04', to: '2026-12-04' },
  generatedAt: '2026-12-04T08:00:00.000Z',
  counters: {
    leads: {
      open: 12,
      byStatus: Object.fromEntries(LEAD_STATUSES.map((s) => [s, 1])) as Record<LeadStatus, number>,
      newInRange: 3,
    },
    projects: { design: 4, site: 2, running: 6 },
    complaints: { OPEN: 1, ASSIGNED: 2, RESOLVED: 0, CLOSED: 5, pending: 3 },
    value: { pipeline: 1850000, wonInRange: 450000, pipelineCapped: false },
  },
  staff: { date: '2026-12-04', offDay: false, tracked: 15, present: 13, absent: 2 },
  people: [
    {
      userId: 'u_sales',
      name: 'Anita',
      designation: 'Sales Executive',
      attendance: { daysPresent: 1, inAt: '2026-12-04T04:30:00.000Z', outAt: null },
      activity: {
        firstAt: null,
        lastAt: null,
        calls: 8,
        answeredCalls: 6,
        talkSeconds: 900,
        leadsHandled: 4,
        proposalsGenerated: 1,
        proposalsSent: 1,
        posts: 0,
        comments: 0,
      },
      target: { month: '2026-12', amount: 1000000, achieved: 450000, carriedFrom: null },
    },
  ],
  attention: null,
  recent: null,
  errors: [],
};

describe('Reporting & Dashboard tools', () => {
  it('blocks roles without dashboard:VIEW, allows ADMIN full data, and strips rupee value/targets when hidesMoney=true', async () => {
    const repo = new FakeAssistantRepository();
    const registry = new ToolRegistry(repo);
    const dashboard: DashboardPublicContract = {
      getOverview: async () => SAMPLE_DASHBOARD,
    };

    registerReportingTools(registry, { dashboard });

    // SALES does not have dashboard:VIEW under DEFAULT_MATRIX
    expect(registry.listToolsForActor(SALES)).toHaveLength(0);
    const denied = await registry.executeCall(
      {
        actor: SALES,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      { id: 'tc1', name: 'reporting_dashboard_overview', rawArguments: '{}' },
    );
    expect(denied.action.status).toBe('FAILED');
    expect(denied.action.errorCode).toBe('NOT_FOUND');

    // ADMIN sees full counters including rupee pipeline value & targets
    const adminRes = await registry.executeCall(
      {
        actor: ADMIN,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'r1:0:1',
      },
      { id: 'tc2', name: 'reporting_dashboard_overview', rawArguments: '{}' },
    );
    expect(adminRes.action.status).toBe('SUCCEEDED');
    const adminData = adminRes.llmPayload['data'] as DashboardDto;
    expect(adminData.counters?.value).toEqual({
      pipeline: 1850000,
      wonInRange: 450000,
      pipelineCapped: false,
    });
    expect(adminData.people?.[0]?.target?.amount).toBe(1000000);

    // Grant OFFICE dashboard:VIEW while keeping payments:NONE (hidesMoney=true) -> money & targets stripped
    const customMatrix: PermissionMatrix = {
      ...DEFAULT_MATRIX,
      OFFICE: { ...DEFAULT_MATRIX.OFFICE, dashboard: { level: 'VIEW', scope: 'ALL' } },
    };
    useMatrix(customMatrix);
    try {
      const officeRes = await registry.executeCall(
        {
          actor: OFFICE,
          runId: 'r1',
          conversationId: 'c1',
          step: 0,
          callIndex: 2,
          idempotencyKey: 'r1:0:2',
        },
        { id: 'tc3', name: 'reporting_dashboard_overview', rawArguments: '{}' },
      );
      expect(officeRes.action.status).toBe('SUCCEEDED');
      const officeData = officeRes.llmPayload['data'] as Record<string, unknown>;
      const officeCounters = officeData['counters'] as Record<string, unknown>;
      expect(officeCounters['value']).toBeUndefined();
      const officePeople = officeData['people'] as Array<Record<string, unknown>>;
      expect(officePeople[0]?.['target']).toBeNull();
    } finally {
      useMatrix(DEFAULT_MATRIX);
    }
  });
});

describe('individual activity reports', () => {
  async function report(to: string, outAt: string | null, timeZone = 'Asia/Kolkata') {
    const registry = new ToolRegistry(new FakeAssistantRepository());
    registerReportingTools(registry, {
      timeZone,
      dashboard: {
        getOverview: async () => ({
          ...SAMPLE_DASHBOARD,
          range: { from: '2026-12-04', to },
          people: SAMPLE_DASHBOARD.people!.map((p) => ({
            ...p,
            attendance: { ...p.attendance!, outAt },
            activity: { ...p.activity!, firstAt: '2026-12-04T05:15:00Z' },
          })),
        }),
      },
      leads: {
        recentStaffActions: async (_actor, id, start, end) => {
          if (
            id !== 'u_sales' ||
            start.toISOString() !== '2026-12-03T18:30:00.000Z' ||
            end.toISOString() !== '2026-12-04T18:30:00.000Z'
          )
            return [];
          return [
            { leadName: 'Example client', type: 'VISIT', at: new Date('2026-12-04T05:15:00Z') },
          ];
        },
        dailyWork: async () => [
          {
            userId: 'u_sales',
            visits: 1,
            estimates: 2,
            designs: 0,
            brochuresSent: 0,
            proposalsSent: 1,
          },
        ],
      },
    });
    const result = await registry.executeCall(
      {
        actor: ADMIN,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      {
        id: 'tc1',
        name: 'reporting_dashboard_overview',
        rawArguments: JSON.stringify({
          staffName: 'anita',
          from: '2026-12-04',
          to,
        }),
      },
    );
    expect(result.action.status).toBe('SUCCEEDED');
    return result.llmPayload['data'];
  }

  it('gives the model local punches, elapsed time and the actual lead actions', async () => {
    const data = await report('2026-12-04', '2026-12-04T13:30:00Z');
    expect(data).toMatchObject({
      timeZone: 'Asia/Kolkata',
      people: [
        {
          attendance: {
            checkInLocal: '2026-12-04 10:00 AM',
            checkOutLocal: '2026-12-04 7:00 PM',
            attendanceSpanMinutes: 540,
          },
          activity: { firstActivityLocal: '2026-12-04 10:45 AM' },
          recordedWork: { visits: 1, estimates: 2 },
          recentLeadActions: [
            { leadName: 'Example client', type: 'VISIT', atLocal: '2026-12-04 10:45 AM' },
          ],
        },
      ],
    });
    expect(JSON.stringify(data)).not.toContain('04:30:00');
  });

  it('uses configured timezone and leaves an incomplete shift open', async () => {
    expect(await report('2026-12-04', null, 'Asia/Thimphu')).toMatchObject({
      people: [
        {
          attendance: {
            checkInLocal: '2026-12-04 10:30 AM',
            checkOutLocal: null,
            attendanceSpanMinutes: null,
          },
        },
      ],
    });
  });

  it('does not turn a multi-day range into one shift', async () => {
    const reportData = await report('2026-12-07', '2026-12-07T13:30:00Z');
    expect(reportData).toMatchObject({ people: [{ attendance: { daysPresent: 1 } }] });
    expect(JSON.stringify(reportData)).not.toContain('attendanceSpanMinutes');
  });
});
