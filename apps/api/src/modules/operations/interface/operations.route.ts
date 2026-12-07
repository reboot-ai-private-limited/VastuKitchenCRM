import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  completeStageBodySchema,
  listOpsQuerySchema,
  opsCardSchema,
  opsPaymentParamsSchema,
  recordPaymentBodySchema,
  removeFileQuerySchema,
  setOrderValueBodySchema,
  addValueEntryBodySchema,
  projectValueSchema,
  opsItemParamsSchema,
  opsProjectParamsSchema,
  opsProjectSchema,
  opsRequirementParamsSchema,
  opsStageParamsSchema,
  raiseRequirementBodySchema,
  resolveRequirementBodySchema,
  setForecastBodySchema,
  setItemBodySchema,
  uploadTicketSchema,
} from '@vastu/contracts';
import { requireSection } from '@/shared/access/permissions.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

const TAG = ['Operations'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const notFound = errorResponse('Not found (also when you may not see this job)');
const ok = (s: z.ZodTypeAny) => ({ 200: okResponse('OK', s), 404: notFound });

const doc = (
  method: 'get' | 'post' | 'put' | 'patch',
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

const base = '/api/operations';
doc(
  'get',
  base,
  'Jobs I can see (`view=all`) or only those whose current stage I work (`view=mine`)',
  { query: listOpsQuerySchema },
  ok(z.array(opsCardSchema)),
  'Late first, then by forecast date.',
);
doc(
  'get',
  `${base}/{projectId}`,
  'A job: stages, forecasts, lists, requirements',
  { params: opsProjectParamsSchema },
  ok(opsProjectSchema),
  'PAYMENT is left out for roles that may not see money.',
);
doc(
  'post',
  `${base}/{projectId}/start`,
  'Send to production (design must be approved)',
  { params: opsProjectParamsSchema },
  {
    201: okResponse('Started', opsProjectSchema),
    409: errorResponse('Not approved / already started'),
  },
);
doc(
  'put',
  `${base}/{projectId}/stages/{stage}/forecast`,
  'Set or move a forecast date',
  { params: opsStageParamsSchema, body: json(setForecastBodySchema) },
  ok(opsProjectSchema),
  'Moving a date needs a reason and alerts the Admins.',
);
doc(
  'put',
  `${base}/{projectId}/stages/{stage}/items/{item}`,
  'Tick a list or factory step (with files)',
  { params: opsItemParamsSchema, body: json(setItemBodySchema) },
  ok(opsProjectSchema),
);
doc(
  'post',
  `${base}/{projectId}/stages/{stage}/complete`,
  'Mark a stage done',
  { params: opsStageParamsSchema, body: json(completeStageBodySchema) },
  ok(opsProjectSchema),
  'PAYMENT needs the amount and mode; HANDOVER closes the project.',
);
doc(
  'post',
  `${base}/{projectId}/requirements`,
  'Raise an additional requirement (text, photos, video, voice note)',
  { params: opsProjectParamsSchema, body: json(raiseRequirementBodySchema) },
  { 201: okResponse('Added', opsProjectSchema), 404: notFound },
);
doc(
  'post',
  `${base}/{projectId}/requirements/{requirementId}/resolve`,
  'Resolve a requirement',
  { params: opsRequirementParamsSchema, body: json(resolveRequirementBodySchema) },
  ok(opsProjectSchema),
);
doc(
  'post',
  `${base}/{projectId}/uploads/sign`,
  'Upload ticket for lists, photos, videos and voice notes',
  { params: opsProjectParamsSchema },
  ok(uploadTicketSchema),
);

doc(
  'post',
  `${base}/{projectId}/payments`,
  'Record a payment (part or full, any mode) — Accounts/Admin',
  { params: opsProjectParamsSchema, body: json(recordPaymentBodySchema) },
  { 201: okResponse('Recorded', opsProjectSchema) },
);
doc(
  'get',
  `${base}/{projectId}/value`,
  'Project value history, received and due',
  { params: opsProjectParamsSchema },
  ok(projectValueSchema),
);
doc(
  'post',
  `${base}/{projectId}/value`,
  'Add to (or reduce) the project value — Accounts/Admin',
  { params: opsProjectParamsSchema, body: json(addValueEntryBodySchema) },
  ok(projectValueSchema),
);
doc(
  'patch',
  `${base}/{projectId}/order-value`,
  'Set the order value (what the customer owes)',
  { params: opsProjectParamsSchema, body: json(setOrderValueBodySchema) },
  ok(opsProjectSchema),
);

export interface OperationsControllers {
  list: RequestHandler;
  get: RequestHandler;
  start: RequestHandler;
  setForecast: RequestHandler;
  setItem: RequestHandler;
  complete: RequestHandler;
  raise: RequestHandler;
  resolve: RequestHandler;
  signUpload: RequestHandler;
  recordPayment: RequestHandler;
  removePayment: RequestHandler;
  setOrderValue: RequestHandler;
  getValue: RequestHandler;
  addValue: RequestHandler;
  removeItemFile: RequestHandler;
  removeRequirementMedia: RequestHandler;
}

/** Mounted at `/api/operations`. */
export function buildOperationsRouter(c: OperationsControllers): Router {
  const r = Router();
  // The Production tab: whoever the matrix allows (every project role by default).
  r.use(authenticate, requireSection('production'));
  const project = validate({ params: opsProjectParamsSchema });
  r.get('/', authenticate, validate({ query: listOpsQuerySchema }), c.list);
  r.get('/:projectId', authenticate, project, c.get);
  r.post('/:projectId/start', authenticate, project, c.start);
  r.put(
    '/:projectId/stages/:stage/forecast',
    authenticate,
    validate({ params: opsStageParamsSchema, body: setForecastBodySchema }),
    c.setForecast,
  );
  r.put(
    '/:projectId/stages/:stage/items/:item',
    authenticate,
    validate({ params: opsItemParamsSchema, body: setItemBodySchema }),
    c.setItem,
  );
  r.post(
    '/:projectId/stages/:stage/complete',
    authenticate,
    validate({ params: opsStageParamsSchema, body: completeStageBodySchema }),
    c.complete,
  );
  r.post(
    '/:projectId/requirements',
    authenticate,
    validate({ params: opsProjectParamsSchema, body: raiseRequirementBodySchema }),
    c.raise,
  );
  r.post(
    '/:projectId/requirements/:requirementId/resolve',
    authenticate,
    validate({ params: opsRequirementParamsSchema, body: resolveRequirementBodySchema }),
    c.resolve,
  );
  r.post('/:projectId/uploads/sign', authenticate, project, c.signUpload);
  // Money: Accounts and Admin (checked in the use cases), never shown to roles without it.
  r.post(
    '/:projectId/payments',
    validate({ params: opsProjectParamsSchema, body: recordPaymentBodySchema }),
    c.recordPayment,
  );
  r.delete(
    '/:projectId/payments/:paymentId',
    validate({ params: opsPaymentParamsSchema }),
    c.removePayment,
  );
  r.get('/:projectId/value', validate({ params: opsProjectParamsSchema }), c.getValue);
  r.post(
    '/:projectId/value',
    validate({ params: opsProjectParamsSchema, body: addValueEntryBodySchema }),
    c.addValue,
  );
  r.patch(
    '/:projectId/order-value',
    validate({ params: opsProjectParamsSchema, body: setOrderValueBodySchema }),
    c.setOrderValue,
  );
  r.delete(
    '/:projectId/stages/:stage/items/:item/files',
    validate({ params: opsItemParamsSchema, query: removeFileQuerySchema }),
    c.removeItemFile,
  );
  r.delete(
    '/:projectId/requirements/:requirementId/media',
    validate({ params: opsRequirementParamsSchema, query: removeFileQuerySchema }),
    c.removeRequirementMedia,
  );
  return r;
}
