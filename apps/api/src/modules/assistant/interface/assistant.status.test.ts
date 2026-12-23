import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SettingKey, SettingValue } from '@vastu/contracts';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import { errorHandler } from '@/shared/http/error-handler.js';
import { signAccessToken } from '@/shared/http/jwt.util.js';
import { GetAssistantStatusUseCase } from '../application/usecases/getAssistantStatus.usecase.js';
import { makeGetAssistantStatusController } from './assistant.controller.js';
import { buildAssistantRouter } from './assistant.route.js';

const ADMIN_ID = '507f1f77bcf86cd799439011';
const SALES_ID = '507f1f77bcf86cd799439012';
const HR_ID = '507f1f77bcf86cd799439013';
const CUSTOMER_ID = '507f1f77bcf86cd799439014';

class FakeSettings implements SettingsPublicContract {
  values: Record<SettingKey, boolean | number | string> = {
    'projects.autoCreateOnWon': true,
    'projects.googleReviewLink': '',
    'projects.reviewMessage': '',
    'inventory.allowStandalonePurchase': true,
    'inventory.allowStandaloneSales': true,
    'gatePass.requireDispatchRelease': true,
    'leads.stuckDays': 2,
    'leads.autoAssignToCreator': true,
    'leads.leadersHandOutUnassigned': true,
    'whatsapp.leadersSeeAll': true,
    'leads.measurementLeadAssigns': true,
    'leads.estimationLeadAssigns': true,
    'reports.dailyEnabled': false,
    'reports.dailyTime': '18:00',
    'reminders.unseenDays': 2,
    'reminders.noActionDays': 2,
    'reminders.stagnantMax': 3,
    'hr.salaryboxWriteBack': false,
    'hr.expenses': false,
    'hr.expensePayWithSalary': false,
    'hr.expenseProofAbove': 0,
  'reminders.complaintDays': 3,
    'docs.maxFileMb': 10,
    'hr.weeklyOff': 'SUN',
    'proposals.defaultTerms': 'Terms',
    'proposals.alertAdminsSeen': false,
    'proposals.alertAdminsSent': false,
    'company.name': 'Vaastu',
    'company.tagline': 'Tag',
    'company.address': 'Addr',
    'company.phone': '+91 1',
    'ai.enabled': true,
    'ai.requireWhatsappApproval': false,
  };

  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    return this.values[key] as SettingValue<K>;
  }
}

describe('GET /api/assistant/status', () => {
  let base = '';
  let server: ReturnType<ReturnType<typeof express>['listen']>;
  let settings: FakeSettings;
  let pilotAdminOnly = false;
  let llmConfigured = false;

  beforeAll(async () => {
    settings = new FakeSettings();
    const getStatus = new GetAssistantStatusUseCase(
      settings,
      {
        isConfigured: () => llmConfigured,
        complete: async () => {
          throw new Error('not called');
        },
      },
      () => pilotAdminOnly,
    );

    const app = express();
    app.use(express.json());
    app.use(
      '/api/assistant',
      buildAssistantRouter({
        status: makeGetAssistantStatusController(getStatus),
        isPilotAdminOnly: () => pilotAdminOnly,
      }),
    );
    app.use(errorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as AddressInfo;
        base = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });

  it('returns 401 when unauthenticated', async () => {
    const res = await fetch(`${base}/api/assistant/status`);
    expect(res.status).toBe(401);
  });

  it('returns 403 for CUSTOMER accounts', async () => {
    const token = signAccessToken(CUSTOMER_ID, 'CUSTOMER', false);
    const res = await fetch(`${base}/api/assistant/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(403);
  });

  it('enforces AI_PILOT_ADMIN_ONLY when enabled, blocking non-Admin staff with 403', async () => {
    pilotAdminOnly = true;
    try {
      const salesToken = signAccessToken(SALES_ID, 'SALES', false);
      const salesRes = await fetch(`${base}/api/assistant/status`, {
        headers: { Authorization: `Bearer ${salesToken}` },
      });
      expect(salesRes.status).toBe(403);

      const adminToken = signAccessToken(ADMIN_ID, 'ADMIN', true);
      const adminRes = await fetch(`${base}/api/assistant/status`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(adminRes.status).toBe(200);
      const body = (await adminRes.json()) as { data: { pilotAdminOnly: boolean } };
      expect(body.data.pilotAdminOnly).toBe(true);
    } finally {
      pilotAdminOnly = false;
    }
  });

  it('allows admins and blocks staff even when pilot mode is disabled', async () => {
    pilotAdminOnly = false;
    for (const role of ['SALES', 'HR'] as const) {
      const id = role === 'SALES' ? SALES_ID : HR_ID;
      const token = signAccessToken(id, role, false);
      const res = await fetch(`${base}/api/assistant/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(403);
    }
    const token = signAccessToken(ADMIN_ID, 'ADMIN', true);
    const res = await fetch(`${base}/api/assistant/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
  });
});
