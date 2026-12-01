import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appConfigSchema } from '@vastu/contracts';
import { buildAppConfigRouter } from './appConfig.route.js';
import { errorHandler } from './error-handler.js';

let base = '';
let server: ReturnType<ReturnType<typeof express>['listen']>;

beforeAll(async () => {
  const app = express();
  app.use('/api/app', buildAppConfigRouter());
  app.use(errorHandler);
  await new Promise<void>((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/app`;
});

afterAll(() => {
  server.close();
});

describe('GET /api/app/config', () => {
  it('returns 200 with a payload matching appConfigSchema', async () => {
    const res = await fetch(`${base}/config?platform=android`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('max-age=60');
    const body = (await res.json()) as { success: boolean; data: unknown };
    expect(body.success).toBe(true);
    expect(() => appConfigSchema.parse(body.data)).not.toThrow();
  });

  it('defaults platform to android when omitted and rejects unsupported platforms', async () => {
    const defRes = await fetch(`${base}/config`);
    expect(defRes.status).toBe(200);
    const defBody = (await defRes.json()) as { data: { platform: string } };
    expect(defBody.data.platform).toBe('android');

    const badRes = await fetch(`${base}/config?platform=windows`);
    expect(badRes.status).toBe(400);
  });
});
