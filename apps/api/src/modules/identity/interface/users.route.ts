import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  changeEmployeePhoneSchema,
  createAccountBodySchema,
  createDraftBodySchema,
  createUserBodySchema,
  listUsersQuerySchema,
  paginatedSchema,
  setUserPasswordBodySchema,
  updateUserBodySchema,
  userIdParamsSchema,
  userSchema,
} from '@vastu/contracts';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireSection } from '@/shared/access/permissions.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

const TAG = ['Identity / Users'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/identity/users',
  tags: TAG,
  summary: 'List staff (employees permission)',
  description: 'Customers are left out unless `role=CUSTOMER` is given.',
  security,
  request: { query: listUsersQuerySchema },
  responses: {
    200: okResponse('A page of users', paginatedSchema(userSchema)),
    403: errorResponse('Not allowed'),
  },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/identity/users',
  tags: TAG,
  summary: 'Create a staff account (Admin only)',
  description:
    'Omit `password` for someone who needs no app login (e.g. biometric-only floor staff).',
  security,
  request: { body: json(createUserBodySchema) },
  responses: {
    201: okResponse('Created', userSchema),
    400: errorResponse('Invalid details'),
    403: errorResponse('Role not allowed for your account'),
    409: errorResponse('Phone number already in use'),
  },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/identity/users/account',
  tags: TAG,
  summary: 'Create a login-only account: owner, admin, back-office (Admin only)',
  description:
    'No pay or attendance, so it is left out of attendance and payroll. The admin sets the password. HR gets 403.',
  security,
  request: { body: json(createAccountBodySchema) },
  responses: {
    201: okResponse('Created', userSchema),
    403: errorResponse('Not an Admin, or Super admin needed for the Admin role'),
    409: errorResponse('Phone number already in use'),
  },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/identity/users/draft',
  tags: TAG,
  summary: 'Start onboarding someone: a draft with a name and phone (HR, Admin)',
  description:
    'A draft is inactive, cannot log in and is left out of attendance and payroll until onboarding is finished.',
  security,
  request: { body: json(createDraftBodySchema) },
  responses: { 201: okResponse('The draft', userSchema), 409: errorResponse('Phone number already in use') },
});
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/identity/users/{id}',
  tags: TAG,
  summary: 'Get one user (Admin, HR)',
  security,
  request: { params: userIdParamsSchema },
  responses: { 200: okResponse('The user', userSchema), 404: errorResponse('Not found') },
});
openApiRegistry.registerPath({
  method: 'patch',
  path: '/api/identity/users/{id}',
  tags: TAG,
  summary: 'Edit employee details (Admin, HR). Only Admin manages access',
  security,
  request: { params: userIdParamsSchema, body: json(updateUserBodySchema) },
  responses: {
    200: okResponse('Updated', userSchema),
    403: errorResponse('Not allowed'),
    404: errorResponse('Not found'),
  },
});
openApiRegistry.registerPath({
  method: 'delete',
  path: '/api/identity/users/{id}',
  tags: TAG,
  summary: 'Delete a login-only account made by mistake (Admin only)',
  description: 'Employees are never deleted: deactivate them instead.',
  security,
  request: { params: userIdParamsSchema },
  responses: {
    200: okResponse('Deleted', z.object({})),
    400: errorResponse('Not a login-only account'),
    403: errorResponse('Not allowed'),
    404: errorResponse('Not found'),
  },
});
openApiRegistry.registerPath({
  method: 'put',
  path: '/api/identity/users/{id}/password',
  tags: TAG,
  summary: 'Set or reset a password; also gives a no-login employee a login (Admin only)',
  security,
  request: { params: userIdParamsSchema, body: json(setUserPasswordBodySchema) },
  responses: { 200: okResponse('Set', z.object({})), 403: errorResponse('Not allowed') },
});

openApiRegistry.registerPath({
  method: 'put',
  path: '/api/identity/users/{id}/phone',
  tags: TAG,
  security,
  summary: 'Admin changes an employee login number or releases it after exit',
  request: { params: userIdParamsSchema, body: json(changeEmployeePhoneSchema) },
  responses: { 200: okResponse('Changed', z.object({})), 409: errorResponse('Number unavailable or employee changed') },
});

export interface UsersControllers {
  list: RequestHandler;
  get: RequestHandler;
  create: RequestHandler;
  createDraft: RequestHandler;
  createAccount: RequestHandler;
  deleteAccount: RequestHandler;
  update: RequestHandler;
  changePhone: RequestHandler;
  setPassword: RequestHandler;
}

export function buildUsersRouter(c: UsersControllers): Router {
  const router = Router();
  // HR and Admin only. What each may do to WHICH account is decided in the use cases' policy.
  router.use(authenticate, requireSection('employees'));
  const edit = requireSection('employees', 'EDIT');
  router.get('/', validate({ query: listUsersQuerySchema }), c.list);
  router.post('/', edit, validate({ body: createUserBodySchema }), c.create);
  router.post('/account', edit, validate({ body: createAccountBodySchema }), c.createAccount);
  router.post('/draft', edit, validate({ body: createDraftBodySchema }), c.createDraft);
  router.get('/:id', validate({ params: userIdParamsSchema }), c.get);
  router.patch(
    '/:id',
    edit,
    validate({ params: userIdParamsSchema, body: updateUserBodySchema }),
    c.update,
  );
  router.delete('/:id', edit, validate({ params: userIdParamsSchema }), c.deleteAccount);
  router.put(
    '/:id/phone',
    edit,
    validate({ params: userIdParamsSchema, body: changeEmployeePhoneSchema }),
    c.changePhone,
  );
  router.put(
    '/:id/password',
    edit,
    validate({ params: userIdParamsSchema, body: setUserPasswordBodySchema }),
    c.setPassword,
  );
  return router;
}
