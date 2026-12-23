import type { PayslipDto, PayslipEmailsDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { logger } from '@/shared/logging/logger.js';
import type { MailSender } from '@/shared/mail/mail.port.js';
import type { EmployeeProfileRepositoryPort, PayrollRepositoryPort, PayrollRun, Payslip, PayslipMail, PayslipMailHooks, PayslipMailRepositoryPort } from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';

const MAX_ATTEMPTS = 3;
/** Wait after a failed try, times the number of tries so far. */
const RETRY_MS = 60_000;
/** A mail still "sending" after this long belonged to a process that stopped. */
const STALE_MS = 10 * 60_000;

const monthName = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
const isFinal = (p: Payslip, run: PayrollRun) => (p.status ?? run.status) !== 'DRAFT';

/**
 * Payslips by email. Finalizing only writes a queue row per person; the sending happens here, one
 * mail at a time and after the request has been answered. The queue is in the database, so a
 * restart loses nothing.
 */
export class PayslipMailUseCases implements PayslipMailHooks {
  private draining: Promise<void> | null = null;

  constructor(
    private readonly mails: PayslipMailRepositoryPort,
    private readonly payroll: Pick<PayrollRepositoryPort, 'findRun' | 'payslips'>,
    private readonly profiles: Pick<EmployeeProfileRepositoryPort, 'find'>,
    private readonly sender: MailSender,
    private readonly slip: (payslipId: string) => Promise<PayslipDto>,
    private readonly pdf: (slip: PayslipDto) => Promise<Buffer>,
    private readonly clock: BusinessClock,
  ) {}

  async finalized(slips: Array<{ runId: string; userId: string; payslipId: string }>) {
    try {
      await this.mails.queue(slips, this.clock.now());
      void this.drain();
    } catch (cause) {
      // The payslips are finalized either way; HR sees them as not sent and can send them.
      logger.error({ err: String(cause) }, 'could not queue payslip emails');
    }
  }

  async reopened(runId: string, userIds: string[]) {
    try {
      await this.mails.cancel(runId, userIds);
    } catch (cause) {
      logger.error({ err: String(cause) }, 'could not cancel payslip emails');
    }
  }

  private async runAndSlips(runId: string) {
    const run = await this.payroll.findRun(runId);
    if (!run) throw AppError.notFound('No such payroll run.');
    const slips = (await this.payroll.payslips(runId)).filter((p) => isFinal(p, run));
    return { run, slips: slips.sort((a, b) => a.name.localeCompare(b.name)) };
  }

  async status(runId: string): Promise<PayslipEmailsDto> {
    const { slips } = await this.runAndSlips(runId);
    const byUser = new Map((await this.mails.forRun(runId)).map((m) => [m.userId, m]));
    return {
      configured: this.sender.configured(),
      rows: slips.map((p) => {
        const m = byUser.get(p.userId);
        return { userId: p.userId, name: p.name, status: m?.status ?? 'NOT_SENT', to: m?.to ?? null, error: m?.error ?? null, sentAt: m?.sentAt?.toISOString() ?? null };
      }),
    };
  }

  /** HR asks for a send: the people named (again, even if sent), else everyone it has not reached. */
  async send(runId: string, userIds?: string[]): Promise<PayslipEmailsDto> {
    if (!this.sender.configured()) throw AppError.badRequest('Email is not set up on the server yet.');
    const { slips } = await this.runAndSlips(runId);
    const sent = new Set((await this.mails.forRun(runId)).filter((m) => m.status === 'SENT').map((m) => m.userId));
    const chosen = userIds ? slips.filter((p) => userIds.includes(p.userId)) : slips.filter((p) => !sent.has(p.userId));
    if (chosen.length === 0) throw AppError.badRequest(userIds ? 'Only finalized payslips can be sent.' : 'There is nothing left to send.');
    await this.mails.queue(chosen.map((p) => ({ runId, userId: p.userId, payslipId: p.id })), this.clock.now());
    void this.drain();
    return this.status(runId);
  }

  /** Sends what is due. Safe to call any time: while one drain runs, another call waits on it. */
  drain(): Promise<void> {
    this.draining ??= this.work()
      .catch((cause: unknown) => logger.error({ err: String(cause) }, 'payslip mail queue failed'))
      .finally(() => {
        this.draining = null;
      });
    return this.draining;
  }

  private async work() {
    await this.mails.requeueStale(new Date(this.clock.now().getTime() - STALE_MS));
    for (;;) {
      const mail = await this.mails.claim(this.clock.now());
      if (!mail) return;
      await this.mails.save(await this.attempt(mail));
    }
  }

  private async attempt(mail: PayslipMail): Promise<PayslipMail> {
    const attempts = mail.attempts + 1;
    const fail = (status: PayslipMail['status'], error: string | null): PayslipMail => ({ ...mail, attempts, status, error });
    try {
      const run = await this.payroll.findRun(mail.runId);
      const stored = run ? (await this.payroll.payslips(mail.runId)).find((p) => p.userId === mail.userId) : undefined;
      if (!run || !stored || !isFinal(stored, run)) return fail('CANCELLED', null);
      // Read at send time, so an address added or corrected since is the one used.
      const to = (await this.profiles.find(mail.userId))?.email?.trim() || null;
      if (!to) return { ...fail('NO_EMAIL', 'No email address on their HR profile.'), to: null };
      mail = { ...mail, to };
      if (!this.sender.configured()) return { ...fail('FAILED', 'Email is not set up on the server.'), to };
      const slip = await this.slip(stored.id);
      const company = slip.company?.name || 'Your company';
      const revised = mail.sentAt !== null;
      await this.sender.send({
        to,
        subject: `${revised ? 'Revised payslip' : 'Payslip'} for ${monthName(slip.month)} - ${company}`,
        text: `Hello ${slip.name},\n\nYour ${revised ? 'revised ' : ''}payslip for ${monthName(slip.month)} is attached. You can also see it in the app under Payslips.\n\n${company}\n`,
        attachments: [{ filename: `payslip-${slip.month}.pdf`, content: await this.pdf(slip), contentType: 'application/pdf' }],
      });
      return { ...fail('SENT', null), to, sentAt: this.clock.now() };
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      logger.warn({ mail: mail.id, err: error }, 'payslip email failed');
      if (attempts >= MAX_ATTEMPTS) return { ...fail('FAILED', error.slice(0, 300)), to: mail.to };
      return { ...fail('QUEUED', error.slice(0, 300)), to: mail.to, nextAttemptAt: new Date(this.clock.now().getTime() + attempts * RETRY_MS) };
    }
  }
}
