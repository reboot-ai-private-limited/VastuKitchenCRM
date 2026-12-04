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
    'leads.stuckDays': 2,
    'reminders.unseenDays': 2,
    'reminders.noActionDays': 2,
    'reminders.stagnantMax': 3,
    'reminders.complaintDays': 3,
    'docs.maxFileMb': 10,
    'hr.weeklyOff': 'SUN',
    'proposals.defaultTerms': 'Terms',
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

  it('returns status flags and filters quickPrompts to sections the caller may view', async () => {
    llmConfigured = false;
    settings.values['ai.enabled'] = true;
    settings.values['ai.requireWhatsappApproval'] = true;

    const salesToken = signAccessToken(SALES_ID, 'SALES', false);
    const salesRes = await fetch(`${base}/api/assistant/status`, {
      headers: { Authorization: `Bearer ${salesToken}` },
    });
    expect(salesRes.status).toBe(200);
    const salesJson = (await salesRes.json()) as {
      data: {
        enabled: boolean;
        configured: boolean;
        requireWhatsappApproval: boolean;
        quickPrompts: Array<{ id: string; section?: string }>;
      };
    };
    expect(salesJson.data.enabled).toBe(true);
    expect(salesJson.data.configured).toBe(false);
    expect(salesJson.data.requireWhatsappApproval).toBe(true);
    expect(salesJson.data.quickPrompts.some((p) => p.section === 'whatsapp')).toBe(true);
    expect(salesJson.data.quickPrompts.some((p) => p.section === 'stocks')).toBe(false);

    const hrToken = signAccessToken(HR_ID, 'HR', false);
    const hrRes = await fetch(`${base}/api/assistant/status`, {
      headers: { Authorization: `Bearer ${hrToken}` },
    });
    expect(hrRes.status).toBe(200);
    const hrJson = (await hrRes.json()) as {
      data: { quickPrompts: Array<{ id: string; section?: string }> };
    };
    expect(hrJson.data.quickPrompts.some((p) => p.section === 'attendance')).toBe(true);
    expect(hrJson.data.quickPrompts.some((p) => p.section === 'whatsapp')).toBe(false);
  });
});
