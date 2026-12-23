import { describe, expect, it, vi } from 'vitest';
import { createBusinessClock } from '@/shared/time/businessClock.js';
import type { SendLog } from '../../domain/ports.js';
import { DailyReportService, type DailyReportDeps } from './sendDailyReport.usecase.js';

const VALUES = ['Thu, 24 Dec', '1 of 1', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const at = (hhmm: string) => new Date(`2026-12-24T${hhmm}:00+05:30`);

/** The log's rule in memory: one claim per day and person, again only after a failure. */
function memoryLog(): SendLog {
  const rows = new Map<string, { variables: string[]; status: string }>();
  return {
    async claim(date, userId, variables) {
      const row = rows.get(date + userId);
      if (row && row.status !== 'FAILED') return null;
      const next = { variables: row?.variables ?? variables, status: 'SENDING' };
      rows.set(date + userId, next);
      return next.variables;
    },
    async markSent(date, userId) {
      rows.get(date + userId)!.status = 'SENT';
    },
    async markFailed(date, userId) {
      rows.get(date + userId)!.status = 'FAILED';
    },
  };
}

function setup(over: { time?: string; now?: string; enabled?: boolean; configured?: boolean } = {}) {
  let now = at(over.now ?? '18:02');
  const send = vi.fn(async (_input: Parameters<DailyReportDeps['messenger']['send']>[0]) => ({
    messageId: 'm',
  }));
  const build = vi.fn(async () => VALUES);
  const service = new DailyReportService({
    build: { execute: build },
    recipients: { getSuperAdmins: async () => [{ id: 'u1', name: 'Owner', phone: '+919000000001' }] },
    messenger: { configured: over.configured ?? true, send },
    log: memoryLog(),
    schedule: async () => ({ enabled: over.enabled ?? true, time: over.time ?? '18:00' }),
    refreshAttendance: async () => {
      throw new Error('biometric down');
    },
    clock: { ...createBusinessClock('Asia/Kolkata'), now: () => now },
  });
  return { service, send, build, setNow: (hhmm: string) => (now = at(hhmm)) };
}

describe('the scheduled report', () => {
  it('waits for the set time, then sends once that day', async () => {
    const { service, send, setNow } = setup({ now: '17:58' });
    expect(await service.runDue()).toEqual({ sent: 0, failed: 0 });
    setNow('18:03');
    expect(await service.runDue()).toEqual({ sent: 1, failed: 0 });
    setNow('18:08');
    expect(await service.runDue()).toEqual({ sent: 0, failed: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toEqual({
      to: '+919000000001',
      variables: VALUES,
      idempotencyKey: 'daily-report:2026-12-24:u1',
    });
  });

  it('tries a failed send again with the same key', async () => {
    const { service, send } = setup();
    send.mockRejectedValueOnce(new Error('down'));
    expect(await service.runDue()).toEqual({ sent: 0, failed: 1 });
    expect(await service.runDue()).toEqual({ sent: 1, failed: 0 });
    expect(send.mock.calls[1]![0].idempotencyKey).toBe(send.mock.calls[0]![0].idempotencyKey);
  });

  it.each([{ enabled: false }, { configured: false }])('does nothing when %o', async (over) => {
    const { service, send, build } = setup(over);
    expect(await service.runDue()).toEqual({ sent: 0, failed: 0 });
    expect(build).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('preview and test send', () => {
  it('previews without sending and says what is missing', async () => {
    const { service, send } = setup({ configured: false });
    const preview = await service.preview();
    expect(preview.text).toContain('*Office and accounts:* g');
    expect(preview.problem).toMatch(/template id/);
    expect(send).not.toHaveBeenCalled();
  });

  it('sends a test only to a Super admin asking for it', async () => {
    const { service, send } = setup();
    await expect(service.sendTest('someone-else')).rejects.toThrow(/Super admin/);
    await service.sendTest('u1');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0].idempotencyKey).toBeUndefined();
  });
});
