import { Router } from 'express';
import {
  appConfigQuerySchema,
  appConfigSchema,
  type AppConfigDto,
  type AppConfigQueryDto,
} from '@vastu/contracts';
import { env } from '@/config/env.js';
import { sendSuccess } from './response.util.js';
import { errorResponse, okResponse, openApiRegistry } from './swagger.util.js';
import { validate } from './validate.middleware.js';

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/app/config',
  tags: ['App'],
  summary: 'Mobile app launch configuration (public, cacheable)',
  request: { query: appConfigQuerySchema },
  responses: {
    200: okResponse('App configuration', appConfigSchema),
    400: errorResponse('Invalid platform'),
  },
});

export function buildAppConfigRouter(): Router {
  const router = Router();
  router.get('/config', validate({ query: appConfigQuerySchema }), (req, res) => {
    const { platform } = req.query as unknown as AppConfigQueryDto;
    const data: AppConfigDto = {
      platform,
      minVersion: env.MOBILE_MIN_VERSION,
      recommendedVersion: env.MOBILE_RECOMMENDED_VERSION,
      storeUrl: env.MOBILE_STORE_URL ?? null,
      apkUrl: platform === 'android' ? (env.MOBILE_APK_URL ?? null) : null,
      maintenance: {
        active: env.MOBILE_MAINTENANCE_ACTIVE,
        message: env.MOBILE_MAINTENANCE_MESSAGE,
      },
      polling: { unreadSec: 30, chatSec: 15 },
      uploadMaxBytes: env.UPLOAD_MAX_RELAY_MB * 1024 * 1024,
      features: { callLogging: env.FEATURE_CALL_LOGGING },
    };
    res.setHeader('Cache-Control', 'public, max-age=60');
    sendSuccess(req, res, data);
  });
  return router;
}
