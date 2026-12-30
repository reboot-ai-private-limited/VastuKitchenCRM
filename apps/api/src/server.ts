import mongoose from 'mongoose';
import { env, isProduction } from '@/config/env.js';
import { logger } from '@/shared/logging/logger.js';
import { SWAGGER_DOCS_PATH } from '@/shared/http/swagger.util.js';
import { startIntervalJob, type IntervalJob } from '@/shared/jobs/intervalJob.js';
import { createApp } from './app.js';

const SHUTDOWN_TIMEOUT_MS = 15_000;

async function start() {
  try {
    await mongoose.connect(env.MONGO_URI);
  } catch (cause) {
    logger.fatal({ err: String(cause) }, 'failed to connect to MongoDB');
    process.exit(1);
  }
  logger.info('connected to MongoDB');

  const jobs: IntervalJob[] = [];
  let ready: Promise<void> = Promise.resolve();
  let countries: Promise<unknown> = Promise.resolve();
  const app = createApp({
    onContainers: ({ reminders, access, operations, hr, inventory, settings, dailyReport }) => {
      // The Admin's roles & permissions matrix, before the first request is served.
      ready = access.load();
      // Added countries must be known before the first phone number is checked.
      countries = settings.countries.list();
      inventory
        .seedDefaults()
        .catch((cause: unknown) =>
          logger.error({ err: String(cause) }, 'could not seed inventory defaults'),
        );
      operations.contract
        .repairClearances()
        .catch((cause: unknown) =>
          logger.error({ err: String(cause) }, 'could not repair payment clearances'),
        );
      // Scheduled jobs run on ONE instance only (ENABLE_CRON); see docs/03-architecture/deployment.md.
      if (env.ENABLE_CRON) {
        jobs.push(
          startIntervalJob('reminders', env.REMINDER_INTERVAL_MINUTES * 60_000, () =>
            reminders.contract.run(),
          ),
        );
        // Biometric punches into attendance, every few minutes (idempotent; skips corrected days).
        jobs.push(startIntervalJob('biometric-punches', env.BIOMETRIC_SYNC_MINUTES * 60_000, () => hr.syncPunches()));
        // The Super admin's daily WhatsApp summary; it waits for the time set in Settings.
        jobs.push(startIntervalJob('daily-report', 5 * 60_000, () => dailyReport.contract.runDue()));
        // Payslip emails left waiting by a restart or a failed try.
        jobs.push(startIntervalJob('employee-exits', 60_000, () => hr.processExits()));
        jobs.push(startIntervalJob('payslip-mail', 60_000, () => hr.sendQueuedMail()));
      } else {
        logger.info('scheduled jobs are off (ENABLE_CRON=false)');
      }
    },
  });

  try {
    await ready;
  } catch (cause) {
    logger.error({ err: String(cause) }, 'could not load the permissions matrix; using defaults');
  }
  try {
    await countries;
  } catch (cause) {
    logger.error({ err: String(cause) }, 'could not load the countries; using India, Bhutan, Nepal');
  }

  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Vastu API listening');
    if (!isProduction) {
      logger.info(
        { url: `http://localhost:${env.PORT}${SWAGGER_DOCS_PATH}` },
        'Swagger docs available',
      );
    }
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'signal received, draining');
    const force = setTimeout(() => {
      logger.fatal('drain timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    force.unref();

    for (const job of jobs) job.stop();

    server.close(() => {
      mongoose
        .disconnect()
        .catch((cause: unknown) =>
          logger.error({ err: String(cause) }, 'error disconnecting MongoDB'),
        )
        .finally(() => {
          logger.info('shutdown complete');
          process.exit(0);
        });
    });
    server.closeIdleConnections?.();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void start();
