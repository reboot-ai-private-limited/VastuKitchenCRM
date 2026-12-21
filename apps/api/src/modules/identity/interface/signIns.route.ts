import { Router, type RequestHandler } from 'express';
import {
  listSignInsQuerySchema,
  signInPageSchema,
  userAccessSchema,
  userIdParamsSchema,
} from '@vastu/contracts';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

const TAG = ['Identity / Sign-ins'];
const security = [{ bearerAuth: [] }];

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/identity/sign-ins',
  tags: TAG,
  summary: 'Who has signed in, and from where (Admin; Office: customers; HR: staff)',
  security,
  request: { query: listSignInsQuerySchema },
  responses: { 200: okResponse('A page of people', signInPageSchema), 403: errorResponse('Not allowed') },
});
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/identity/sign-ins/{id}',
  tags: TAG,
  summary: "One person's numbers and devices",
  security,
  request: { params: userIdParamsSchema },
  responses: { 200: okResponse('Access', userAccessSchema), 404: errorResponse('Not found') },
});

export function buildSignInsRouter(c: { list: RequestHandler; get: RequestHandler }): Router {
  const router = Router();
  router.use(authenticate, requireRole('ADMIN', 'OFFICE', 'HR'));
  router.get('/', validate({ query: listSignInsQuerySchema }), c.list);
  router.get('/:id', validate({ params: userIdParamsSchema }), c.get);
  return router;
}
