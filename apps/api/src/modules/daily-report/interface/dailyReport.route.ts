import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { dailyReportPreviewSchema, type RoleName } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import type { DailyReportService } from '../application/usecases/sendDailyReport.usecase.js';

const TAG = ['Daily report'];
const security = [{ bearerAuth: [] }];

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/daily-report/preview',
  tags: TAG,
  security,
  summary: 'The daily WhatsApp report as it would read now, without sending it (Super admin)',
  responses: {
    200: okResponse('The message', dailyReportPreviewSchema),
    403: errorResponse('Super admin only'),
  },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/daily-report/test',
  tags: TAG,
  security,
  summary: 'Send the daily report now to yourself only (Super admin)',
  responses: {
    200: okResponse('Sent', z.null()),
    403: errorResponse('Super admin only'),
    409: errorResponse('WhatsApp is not set up'),
  },
});

export type IsSuperAdmin = (actor: { role: RoleName; isLead: boolean }) => Promise<boolean>;

const user = (req: Request) => {
  if (!req.user) throw AppError.unauthenticated();
  return req.user;
};

export function buildDailyReportRouter(
  service: DailyReportService,
  isSuperAdmin: IsSuperAdmin,
): Router {
  const superOnly: RequestHandler = asyncHandler(async (req, _res, next) => {
    if (!(await isSuperAdmin(user(req)))) throw AppError.forbidden('Super admin only.');
    next();
  });
  const router = Router();
  router.use(authenticate, superOnly);
  router.get(
    '/preview',
    asyncHandler(async (req, res) => {
      sendSuccess(req, res, await service.preview(), 'OK');
    }),
  );
  router.post(
    '/test',
    asyncHandler(async (req, res) => {
      await service.sendTest(user(req).sub);
      sendSuccess(req, res, null, 'Sent to your WhatsApp.');
    }),
  );
  return router;
}
