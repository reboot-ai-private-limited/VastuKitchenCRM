import { AppError } from '@/shared/errors/AppError.js';
import { logger } from '@/shared/logging/logger.js';
import type { BusinessClock } from '@/shared/time/businessClock.js';
import type {
  RecipientDirectory,
  ReportMessenger,
  ReportSchedule,
  SendLog,
} from '../../domain/ports.js';
import { reportText } from '../../domain/report.js';
import type { BuildReportUseCase } from './buildReport.usecase.js';

export interface DailyReportRunResult {
  sent: number;
  failed: number;
}

export interface DailyReportDeps {
  build: Pick<BuildReportUseCase, 'execute'>;
  recipients: RecipientDirectory;
  messenger: ReportMessenger;
  log: SendLog;
  schedule: () => Promise<ReportSchedule>;
  /** Brings biometric punches into attendance before counting who is in. */
  refreshAttendance: () => Promise<unknown>;
  clock: BusinessClock;
}

const NOT_CONFIGURED =
  'WhatsApp is not set up for this report: add the template id (WA_AGENT_DAILY_REPORT_TEMPLATE_ID) and the WA AGENT keys to the API.';

export class DailyReportService {
  constructor(private readonly deps: DailyReportDeps) {}

  /**
   * The scheduled run: nothing until the set time, then once per Super admin per day. A failed send
   * is tried again at later runs the same day; a day that was missed is not sent afterwards.
   */
  async runDue(): Promise<DailyReportRunResult> {
    const result = { sent: 0, failed: 0 };
    const { messenger, clock, log } = this.deps;
    const { enabled, time } = await this.deps.schedule();
    if (!enabled || !messenger.configured) return result;
    const now = clock.now();
    const date = clock.dateOf(now);
    if (now < clock.at(date, time)) return result;

    const recipients = await this.deps.recipients.getSuperAdmins();
    let built: Promise<string[]> | undefined;
    for (const person of recipients) {
      built ??= this.fresh();
      const variables = await log.claim(date, person.id, await built, now);
      if (!variables) continue;
      try {
        const { messageId } = await messenger.send({
          to: person.phone,
          variables,
          idempotencyKey: `daily-report:${date}:${person.id}`,
        });
        await log.markSent(date, person.id, messageId);
        result.sent++;
      } catch (err) {
        logger.error({ err: String(err), userId: person.id }, 'daily report not sent');
        await log.markFailed(date, person.id, String(err));
        result.failed++;
      }
    }
    return result;
  }

  /** The message as it would read now, and what still stops it from being sent. */
  async preview(): Promise<{ text: string; problem: string | null }> {
    return {
      text: reportText(await this.fresh()),
      problem: this.deps.messenger.configured ? null : NOT_CONFIGURED,
    };
  }

  /** Sends it now to the person asking, outside the schedule and the send log. */
  async sendTest(userId: string): Promise<void> {
    if (!this.deps.messenger.configured) throw AppError.conflict(NOT_CONFIGURED);
    const me = (await this.deps.recipients.getSuperAdmins()).find((p) => p.id === userId);
    if (!me) throw AppError.forbidden('Only a Super admin receives this report.');
    await this.deps.messenger.send({ to: me.phone, variables: await this.fresh() });
  }

  private async fresh(): Promise<string[]> {
    try {
      await this.deps.refreshAttendance();
    } catch (err) {
      logger.warn({ err: String(err) }, 'could not refresh attendance for the daily report');
    }
    return this.deps.build.execute();
  }
}
