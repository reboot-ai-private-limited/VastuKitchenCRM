import { UserModel } from '@/modules/identity/infrastructure/user.schema.js';
import { staffAccessAllowed } from '@/modules/hr/infrastructure/staffAccess.js';
import express from 'express';
import type { Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from '@/config/env.js';
import { buildContainers, type AppContainers } from './container.js';
import { buildApiRouter } from './routes.js';
import { registerSubscribers } from './subscribers.js';
import { errorHandler, notFoundHandler } from '@/shared/http/error-handler.js';
import { requestIdMiddleware } from '@/shared/http/request-id.middleware.js';
import { requestTiming } from '@/shared/http/request-timing.middleware.js';
import { mountSwagger } from '@/shared/http/swagger.util.js';

export interface CreateAppOptions {
  /** Called once with the built modules, for what the server runs besides requests (cron jobs). */
  onContainers?: (containers: AppContainers) => void;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  // Check current access on every request, including tokens issued before a role change.
  app.locals.staffAccessAllowed = async (id: string, issuedAt: number, role: string, lead: boolean) => {
    const user = await UserModel.findById(id).select('role active isLead permissionOverrides phoneChangedAt roleChangedAt').lean();
    if (!user?.active || user.role === 'WORKER' || user.role !== role || !!user.isLead !== lead) return false;
    if (user.roleChangedAt && issuedAt <= user.roleChangedAt.getTime()) return false;
    if (user.phoneChangedAt && issuedAt <= user.phoneChangedAt.getTime()) return false;
    if (!(await staffAccessAllowed(id, issuedAt))) return false;
    return user.permissionOverrides ?? {};
  };
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Request-id FIRST so even a request rejected by helmet/cors is traceable.
  app.use(requestIdMiddleware());
  app.use(requestTiming);
  app.use(helmet());
  // `credentials: true` lets the browser send the refresh cookie; origins are an explicit allowlist.
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
      // Browsers cache the preflight, so a cross-origin web app pays for it once a day, not per call.
      maxAge: 86_400,
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Client',
        'X-Lead-View',
        'X-Request-Id',
        'X-App-Version',
        'X-Platform',
        'X-Device-Id',
        'X-Device-Name',
        'X-OS-Version',
      ],
    }),
  );
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());

  // Containers, then routers (importing a route file registers its OpenAPI paths), THEN swagger.
  const containers = buildContainers();
  registerSubscribers(containers);
  options.onContainers?.(containers);
  app.use('/api', buildApiRouter(containers));
  mountSwagger(app);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
