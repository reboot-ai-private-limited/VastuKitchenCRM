import type { DailyReportRunResult } from './application/usecases/sendDailyReport.usecase.js';

/** The only thing another module (or the scheduler) may use from `daily-report/`. */
export interface DailyReportPublicContract {
  /** Sends today's report if it is due and not yet sent. Safe to call any number of times. */
  runDue(): Promise<DailyReportRunResult>;
}
