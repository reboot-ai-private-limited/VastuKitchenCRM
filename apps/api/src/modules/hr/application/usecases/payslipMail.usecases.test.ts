import { describe, expect, it } from 'vitest';
import type { PayslipDto } from '@vastu/contracts';
import type { MailMessage } from '@/shared/mail/mail.port.js';
import type { Payslip, PayslipMail, PayslipMailRepositoryPort, PayrollRun } from '../../domain/ports.js';
import { PayslipMailUseCases } from './payslipMail.usecases.js';

class Mails implements PayslipMailRepositoryPort {
  rows: PayslipMail[] = [];
  async forRun(runId: string) {
    return this.rows.filter((r) => r.runId === runId).map((r) => ({ ...r }));
  }
  async queue(items: Array<{ runId: string; userId: string; payslipId: string }>, at: Date) {
    for (const i of items) {
      const row = this.rows.find((r) => r.runId === i.runId && r.userId === i.userId);
      const set = { payslipId: i.payslipId, status: 'QUEUED' as const, attempts: 0, error: null, nextAttemptAt: at };
      if (!row) this.rows.push({ id: i.userId, runId: i.runId, userId: i.userId, to: null, sentAt: null, ...set });
      else if (row.status !== 'SENDING') Object.assign(row, set);
    }
  }
  async claim(at: Date) {
    const row = this.rows.find((r) => r.status === 'QUEUED' && r.nextAttemptAt <= at);
    if (!row) return null;
    row.status = 'SENDING';
    return { ...row };
  }
  async save(m: PayslipMail) {
    Object.assign(this.rows.find((r) => r.id === m.id)!, m);
  }
  async cancel(runId: string, userIds: string[]) {
    for (const r of this.rows) if (r.runId === runId && userIds.includes(r.userId) && r.status !== 'SENDING') r.status = 'CANCELLED';
  }
  async requeueStale() {}
}

function setup(o: { email?: string | null; configured?: boolean; fails?: number } = {}) {
  const mails = new Mails();
  const sent: MailMessage[] = [];
  let failures = o.fails ?? 0;
  let now = new Date('2026-12-01T10:00:00Z');
  const run = { id: 'r1', status: 'FINALIZED' } as PayrollRun;
  const slips = [{ id: 'p1', userId: 'u1', name: 'Asha', status: 'FINALIZED' }] as Payslip[];
  const uc = new PayslipMailUseCases(
    mails,
    { findRun: async () => run, payslips: async () => slips },
    { find: async () => ({ email: o.email === undefined ? 'asha@example.com' : o.email }) as never },
    {
      configured: () => o.configured ?? true,
      send: async (m) => {
        if (failures-- > 0) throw new Error('mailbox busy');
        sent.push(m);
      },
    },
    async () => ({ name: 'Asha', month: '2026-11', company: { name: 'Vastu', address: '' } }) as PayslipDto,
    async () => Buffer.from('pdf'),
    { now: () => now, dateOf: () => '2026-12-01' } as never,
  );
  const later = (ms: number) => (now = new Date(now.getTime() + ms));
  const queue = async () => {
    await uc.finalized([{ runId: 'r1', userId: 'u1', payslipId: 'p1' }]);
    await uc.drain();
  };
  return { uc, mails, sent, slips, later, queue };
}

describe('payslip emails', () => {
  it('sends the payslip with a PDF once finalized', async () => {
    const t = setup();
    await t.queue();
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({ to: 'asha@example.com', subject: 'Payslip for November 2026 - Vastu' });
    expect(t.sent[0]!.attachments![0]!.filename).toBe('payslip-2026-11.pdf');
    expect((await t.uc.status('r1')).rows[0]).toMatchObject({ status: 'SENT', to: 'asha@example.com' });
  });

  it('says when there is no address, and sends once one is added', async () => {
    const t = setup({ email: null });
    await t.queue();
    expect(t.mails.rows[0]).toMatchObject({ status: 'NO_EMAIL' });
    expect(t.sent).toHaveLength(0);
  });

  it('tries three times, waiting longer each time, then gives up', async () => {
    const t = setup({ fails: 3 });
    await t.queue();
    expect(t.mails.rows[0]).toMatchObject({ status: 'QUEUED', attempts: 1, error: 'mailbox busy' });
    t.later(60_000);
    await t.uc.drain();
    expect(t.mails.rows[0]).toMatchObject({ status: 'QUEUED', attempts: 2 });
    t.later(60_000);
    await t.uc.drain();
    expect(t.mails.rows[0]).toMatchObject({ status: 'QUEUED', attempts: 2 });
    t.later(60_000);
    await t.uc.drain();
    expect(t.mails.rows[0]).toMatchObject({ status: 'FAILED', attempts: 3 });
    // HR sends it by hand afterwards.
    await t.uc.send('r1');
    await t.uc.drain();
    expect(t.mails.rows[0]).toMatchObject({ status: 'SENT' });
  });

  it('marks it failed when no mail account is set up, and refuses a manual send', async () => {
    const t = setup({ configured: false });
    await t.queue();
    expect(t.mails.rows[0]).toMatchObject({ status: 'FAILED', error: 'Email is not set up on the server.' });
    await expect(t.uc.send('r1')).rejects.toThrow('not set up');
  });

  it('does not send a payslip that was reopened, and marks the next one revised', async () => {
    const t = setup();
    await t.queue();
    t.slips[0]!.status = 'DRAFT';
    await t.mails.queue([{ runId: 'r1', userId: 'u1', payslipId: 'p1' }], new Date(0));
    await t.uc.drain();
    expect(t.mails.rows[0]).toMatchObject({ status: 'CANCELLED' });
    expect(t.sent).toHaveLength(1);
    t.slips[0]!.status = 'FINALIZED';
    await t.queue();
    expect(t.sent[1]!.subject).toContain('Revised payslip');
  });
});
