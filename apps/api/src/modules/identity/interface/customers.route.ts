import { Router, type RequestHandler } from 'express';
import {
  addCustomerPhoneBodySchema,
  createCustomerBodySchema,
  customerInviteSchema,
  createCustomerInviteBodySchema,
  removeCustomerPhoneParamsSchema,
  userIdParamsSchema,
  userSchema,
  type RoleName,
} from '@vastu/contracts';
import { requireSection } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

const TAG = ['Identity / Customers'];
const security = [{ bearerAuth: [] }];

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/identity/customers',
  tags: TAG,
  summary: 'Create a customer account, or return the existing one for that phone (Admin, Sales)',
  security,
  request: { body: { content: { 'application/json': { schema: createCustomerBodySchema } } } },
  responses: {
    201: okResponse('Customer', userSchema),
    409: errorResponse('Phone belongs to a staff account'),
  },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/identity/customers/{id}/invite',
  tags: TAG,
  summary: 'Create a one-time sign-in link for a customer (Admin, Sales)',
  description:
    'Valid for the configured number of days; replaces the earlier link for the same number. Send it with the wa.me button.',
  security,
  request: { params: userIdParamsSchema },
  responses: {
    201: okResponse('Invite', customerInviteSchema),
    404: errorResponse('Customer not found'),
  },
});

export interface CustomersControllers {
  create: RequestHandler;
  invite: RequestHandler;
  getPhones: RequestHandler;
  addPhone: RequestHandler;
  removePhone: RequestHandler;
}

export type CustomerAccessCheck = (
  actor: { id: string; role: RoleName; isLead: boolean },
  customerId: string,
) => Promise<boolean>;

export function buildCustomersRouter(
  c: CustomersControllers,
  canAccessCustomer?: CustomerAccessCheck,
): Router {
  const router = Router();
  router.use(authenticate);
  const guardCustomer: RequestHandler = (req, _res, next) => {
    if (!canAccessCustomer) return next();
    if (!req.user) return next(AppError.unauthenticated());
    const customerId = String(req.params['id'] ?? '');
    canAccessCustomer(
      { id: req.user.sub, role: req.user.role, isLead: req.user.isLead },
      customerId,
    )
      .then((ok) => next(ok ? undefined : AppError.notFound('Customer not found.')))
      .catch(next);
  };

  router.post(
    '/',
    requireRole('ADMIN', 'SALES'),
    requireSection('customers', 'EDIT'),
    validate({ body: createCustomerBodySchema }),
    c.create,
  );
  router.post(
    '/:id/invite',
    requireRole('ADMIN', 'SALES'),
    requireSection('customers', 'EDIT'),
    validate({ params: userIdParamsSchema, body: createCustomerInviteBodySchema }),
    guardCustomer,
    c.invite,
  );
  router.get(
    '/:id/phones',
    requireRole('ADMIN', 'SALES', 'OFFICE'),
    requireSection('customers', 'VIEW'),
    validate({ params: userIdParamsSchema }),
    guardCustomer,
    c.getPhones,
  );
  router.post(
    '/:id/phones',
    requireRole('ADMIN', 'SALES'),
    requireSection('customers', 'EDIT'),
    validate({ params: userIdParamsSchema, body: addCustomerPhoneBodySchema }),
    guardCustomer,
    c.addPhone,
  );
  router.delete(
    '/:id/phones/:phone',
    requireRole('ADMIN', 'SALES'),
    requireSection('customers', 'EDIT'),
    validate({ params: removeCustomerPhoneParamsSchema }),
    guardCustomer,
    c.removePhone,
  );
  return router;
}
