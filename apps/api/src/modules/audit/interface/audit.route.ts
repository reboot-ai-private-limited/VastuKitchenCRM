import { Router, type RequestHandler } from 'express';
import { auditPageSchema, listAuditQuerySchema } from '@vastu/contracts';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/audit',
  tags: ['Audit'],
  security: [{ bearerAuth: [] }],
  summary: 'The audit trail (Super admin only)',
  request: { query: listAuditQuerySchema },
  responses: {
    200: okResponse('A page of audit lines', auditPageSchema),
    403: errorResponse('Super admin only'),
  },
} as never);

export function buildAuditRouter(list: RequestHandler): Router {
  const router = Router();
  router.get('/', authenticate, validate({ query: listAuditQuerySchema }), list);
  return router;
}
