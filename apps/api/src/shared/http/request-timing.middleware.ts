import type { RequestHandler } from 'express';
import { logger } from '@/shared/logging/logger.js';
import { getRequestId } from './request-context.js';

const measuredRequests = new Set([
  'POST /api/identity/auth/login',
  'POST /api/identity/auth/refresh',
  'GET /api/dashboard',
  'GET /api/leads',
  'GET /api/projects',
]);

export const requestTiming: RequestHandler = (req, res, next) => {
  const operation = `${req.method} ${req.path.replace(/\/$/, '')}`;
  if (!measuredRequests.has(operation)) return next();

  const startedAt = performance.now();
  const requestId = getRequestId();
  res.once('close', () => {
    const completed = res.writableFinished;
    logger.info({
      event: 'request_timing',
      requestId,
      operation,
      status: completed || res.headersSent ? res.statusCode : null,
      durationMs: Math.round(performance.now() - startedAt),
      completed,
    }, 'API request timing');
  });
  next();
};
