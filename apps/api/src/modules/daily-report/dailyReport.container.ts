import type { Router } from 'express';
import { env } from '@/config/env.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import { createBusinessClock } from '@/shared/time/businessClock.js';
import { WaAgentClient } from '@/shared/whatsapp/waAgentClient.js';
import { BuildReportUseCase } from './application/usecases/buildReport.usecase.js';
import { DailyReportService } from './application/usecases/sendDailyReport.usecase.js';
import type { DailyReportPublicContract } from './dailyReport.public.js';
import type { RecipientDirectory, ReportSources } from './domain/ports.js';
import { MongoSendLog } from './infrastructure/mongoSendLog.adapter.js';
import {
  UnconfiguredReportMessenger,
  WaAgentReportMessenger,
} from './infrastructure/waAgentReportMessenger.adapter.js';
import { buildDailyReportRouter, type IsSuperAdmin } from './interface/dailyReport.route.js';

export interface DailyReportContainer {
  contract: DailyReportPublicContract;
  /** Mounted at `/api/daily-report`. */
  buildRouter: () => Router;
}

export interface DailyReportDeps extends Omit<ReportSources, 'directory'> {
  identity: ReportSources['directory'] & RecipientDirectory;
  settings: SettingsPublicContract;
  isSuperAdmin: IsSuperAdmin;
  refreshAttendance: () => Promise<unknown>;
}

export function buildDailyReportContainer(deps: DailyReportDeps): DailyReportContainer {
  const clock = createBusinessClock(env.BUSINESS_TIMEZONE);
  const messenger =
    env.WA_AGENT_API_KEY &&
    env.WA_AGENT_PHONE_NUMBER_ID &&
    env.WA_AGENT_DAILY_REPORT_TEMPLATE_ID
      ? new WaAgentReportMessenger(
          new WaAgentClient({
            apiKey: env.WA_AGENT_API_KEY,
            phoneNumberId: env.WA_AGENT_PHONE_NUMBER_ID,
            baseUrl: env.WA_AGENT_BASE_URL,
          }),
          env.WA_AGENT_DAILY_REPORT_TEMPLATE_ID,
        )
      : new UnconfiguredReportMessenger();

  const service = new DailyReportService({
    build: new BuildReportUseCase({ ...deps, directory: deps.identity }, clock),
    recipients: deps.identity,
    messenger,
    log: new MongoSendLog(),
    // Read on every run, so a change on the Settings page applies without a restart.
    schedule: async () => {
      const [enabled, time] = await Promise.all([
        deps.settings.get('reports.dailyEnabled'),
        deps.settings.get('reports.dailyTime'),
      ]);
      return { enabled, time };
    },
    refreshAttendance: deps.refreshAttendance,
    clock,
  });

  return {
    contract: { runDue: () => service.runDue() },
    buildRouter: () => buildDailyReportRouter(service, deps.isSuperAdmin),
  };
}
