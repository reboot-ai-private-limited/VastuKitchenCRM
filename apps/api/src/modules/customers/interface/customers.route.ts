import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  addCustomerBodySchema,
  customerBillingBodySchema,
  customerBillingSchema,
  updateCustomerDetailsBodySchema,
  customerIdParamsSchema,
  customerPageSchema,
  customerSchema,
  importCustomersBodySchema,
  importCustomersResultSchema,
  listCustomersQuerySchema,
} from '@vastu/contracts';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { requireSection } from '@/shared/access/permissions.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

const TAG = ['Customers'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const params = { params: customerIdParamsSchema };

const doc = (
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  summary: string,
  request: Record<string, unknown> | undefined,
  responses: Record<string | number, unknown>,
  description?: string,
) =>
  openApiRegistry.registerPath({
    method,
    path,
    tags: TAG,
    security,
    summary,
    ...(description ? { description } : {}),
    ...(request ? { request } : {}),
    responses,
  } as never);

const notFound = errorResponse('Not found (also when the customer is not yours to see)');

doc(
  'get',
  '/api/customers',
  'Customers, those with a project first',
  { query: listCustomersQuerySchema },
  { 200: okResponse('A page of customers', customerPageSchema) },
  'A customer is a person with an account. Admin and Office see all; a Sales person sees the customers whose lead they own. Each customer carries their projects.',
);
doc(
  'get',
  '/api/customers/{customerId}',
  'One customer with their projects',
  params,
  { 200: okResponse('Customer', customerSchema), 404: notFound },
  "`leadId` is the lead behind them: its timeline (GET /api/leads/{id}/timeline) is the customer's timeline.",
);
doc(
  'post',
  '/api/customers',
  'Add someone who is already a customer',
  { body: json(addCustomerBodySchema) },
  {
    201: okResponse('Added', customerSchema),
    409: errorResponse('Already a customer, or the phone belongs to a staff account'),
  },
  'Creates their account and their lead (as Won, from "Existing customer", without making a project). A phone that is already a lead is linked, not duplicated.',
);
doc(
  'post',
  '/api/customers/import',
  'Add many customers from a spreadsheet',
  { body: json(importCustomersBodySchema) },
  { 200: okResponse('What was added and what was skipped', importCustomersResultSchema) },
);
doc(
  'post',
  '/api/customers/{customerId}/new-project',
  'Start a new project for an existing customer',
  params,
  { 200: okResponse('Their lead is back in the pipeline (NEW)', customerSchema), 404: notFound },
  'Puts their lead back to New on the same timeline. Its next win makes another project.',
);

doc(
  'get',
  '/api/customers/{customerId}/billing',
  'GST and billing details',
  params,
  { 200: okResponse('Billing details (all null until entered)', customerBillingSchema), 404: notFound },
);
doc(
  'put',
  '/api/customers/{customerId}/billing',
  'Save GST and billing details (Admin and Accounts)',
  { ...params, body: json(customerBillingBodySchema) },
  { 200: okResponse('Saved', customerBillingSchema), 404: notFound },
);

doc(
  'patch',
  '/api/customers/{customerId}/details',
  'Point of contact, city, country and address (Admin, Sales, Back office)',
  { ...params, body: json(updateCustomerDetailsBodySchema) },
  { 200: okResponse('Saved', customerSchema), 404: notFound },
);

doc(
  'post',
  '/api/customers/{customerId}/record',
  'Give a customer with no lead one, so they can be assigned (Admin, Sales)',
  params,
  { 200: okResponse('The customer, with a lead', customerSchema), 404: notFound },
);

doc('delete', '/api/customers/{customerId}', 'Remove a customer account that has no lead and no project (Admin)', params, { 200: okResponse('Removed', z.object({})), 409: errorResponse('It has a lead or a project') },
  'Only an empty shell goes. A customer with a lead or a project is never removed here.');

export interface CustomersControllers {
  remove: RequestHandler;
  list: RequestHandler;
  get: RequestHandler;
  getBilling: RequestHandler;
  saveBilling: RequestHandler;
  add: RequestHandler;
  importCustomers: RequestHandler;
  startNewProject: RequestHandler;
  updateDetails: RequestHandler;
  ensureRecord: RequestHandler;
}

export function buildCustomersRouter(c: CustomersControllers): Router {
  const router = Router();
  router.use(authenticate, requireSection('customers'));
  const p = validate({ params: customerIdParamsSchema });
  const edit = requireSection('customers', 'EDIT');
  // Fixed paths first, so `/import` is never read as a customer id.
  router.post('/import', edit, validate({ body: importCustomersBodySchema }), c.importCustomers);
  router.get('/', validate({ query: listCustomersQuerySchema }), c.list);
  router.post('/', edit, validate({ body: addCustomerBodySchema }), c.add);
  router.get('/:customerId', p, c.get);
  router.get('/:customerId/billing', p, c.getBilling);
  // Everyone who sees the customer reads these; only Admin and Accounts change them.
  router.put(
    '/:customerId/billing',
    requireRole('ADMIN', 'ACCOUNTS'),
    validate({ params: customerIdParamsSchema, body: customerBillingBodySchema }),
    c.saveBilling,
  );
  router.patch(
    '/:customerId/details',
    edit,
    requireRole('ADMIN', 'SALES', 'OFFICE'),
    validate({ params: customerIdParamsSchema, body: updateCustomerDetailsBodySchema }),
    c.updateDetails,
  );
  router.post('/:customerId/record', edit, requireRole('ADMIN', 'SALES'), p, c.ensureRecord);
  router.delete('/:customerId', requireRole('ADMIN'), edit, p, c.remove);
  router.post('/:customerId/new-project', edit, p, c.startNewProject);
  return router;
}
