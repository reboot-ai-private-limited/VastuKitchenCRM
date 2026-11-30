import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  accessMatrixSchema,
  myPermissionsSchema,
  saveAccessMatrixBodySchema,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { AccessUseCases } from '../application/access.usecases.js';

const TAG = ['Roles & permissions'];
const security = [{ bearerAuth: [] }];
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/access/me',
  tags: TAG,
  security,
  summary: 'What the caller may open: one row of the matrix (drives the menu)',
  responses: { 200: okResponse('Row', myPermissionsSchema) },
} as never);
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/access/matrix',
  tags: TAG,
  security,
  summary: 'The roles × sections matrix (Admin)',
  responses: { 200: okResponse('Matrix', accessMatrixSchema), 403: errorResponse('Admin only') },
} as never);
openApiRegistry.registerPath({
  method: 'put',
  path: '/api/access/matrix',
  tags: TAG,
  security,
  summary: 'Save the matrix (Admin). Applies at once.',
  request: { body: { content: { 'application/json': { schema: saveAccessMatrixBodySchema } } } },
  responses: { 200: okResponse('Saved', accessMatrixSchema) },
} as never);
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/access/matrix/reset',
  tags: TAG,
  security,
  summary: 'Back to the defaults (Admin)',
  responses: { 200: okResponse('Reset', z.object({})) },
} as never);

const userOf = (req: Request) => {
  if (!req.user) throw AppError.unauthenticated();
  return req.user;
};

/** Mounted at `/api/access`. Editing is the Admin's alone, whatever the matrix says. */
export function buildAccessRouter(uc: AccessUseCases): Router {
  const r = Router();
  r.use(authenticate);
  r.get(
    '/me',
    asyncHandler(async (req, res) => sendSuccess(req, res, uc.mine(userOf(req).role), 'OK')),
  );
  r.get(
    '/matrix',
    requireRole('ADMIN'),
    asyncHandler(async (req, res) => sendSuccess(req, res, await uc.get(), 'OK')),
  );
  r.put(
    '/matrix',
    requireRole('ADMIN'),
    validate({ body: saveAccessMatrixBodySchema }),
    asyncHandler(async (req, res) =>
      sendSuccess(req, res, await uc.save(userOf(req).sub, req.body.matrix), 'Permissions saved.'),
    ),
  );
  r.post(
    '/matrix/reset',
    requireRole('ADMIN'),
    asyncHandler(async (req, res) =>
      sendSuccess(req, res, await uc.reset(userOf(req).sub), 'Back to the defaults.'),
    ),
  );
  return r;
}
