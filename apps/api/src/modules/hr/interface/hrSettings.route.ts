import { Router, type Request, type RequestHandler } from 'express';
import type { z } from 'zod';
import {
  deleteHrPolicyVersionQuerySchema,
  employeeProfileParamsSchema,
  employeeProfileSchema,
  hrAuditEntrySchema,
  hrAuditQuerySchema,
  hrPolicyParamsSchema,
  hrPolicySchema,
  saveHrPolicyBodySchema,
  updateEmployeeProfileBodySchema,
  type HrPolicyType,
  type HrScopeDto,
} from '@vastu/contracts';
import { z as zod } from 'zod';
import { AppError } from '@/shared/errors/AppError.js';
import { can, permission, requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type {
  DeleteHrPolicyVersionUseCase,
  EmployeeProfileUseCases,
  ListHrAuditUseCase,
  ListHrPoliciesUseCase,
  ResetHrPolicyUseCase,
  SaveHrPolicyUseCase,
} from '../application/usecases/hrSettings.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const T = 'HR / Settings';
const doc = (
  method: 'get' | 'put' | 'post' | 'delete',
  path: string,
  summary: string,
  request: Record<string, unknown> | undefined,
  responses: Record<string | number, unknown>,
  description?: string,
) =>
  openApiRegistry.registerPath({
    method,
    path,
    tags: [T],
    security,
    summary,
    ...(description ? { description } : {}),
    ...(request ? { request } : {}),
    responses,
  } as never);

const denied = errorResponse('No access to HR settings');
doc('get', '/api/hr/policies', 'Every HR policy: default, value in force today, every dated version', undefined, {
  200: okResponse('Policies', zod.array(hrPolicySchema)),
  403: denied,
});
doc(
  'put',
  '/api/hr/policies/{type}',
  'Change a policy from a date',
  { params: hrPolicyParamsSchema, body: json(saveHrPolicyBodySchema) },
  { 200: okResponse('The policy', hrPolicySchema), 400: errorResponse('A value that is not valid'), 403: denied },
  'Starts on `effectiveFrom` and holds until the next version in the same scope. Saving the same scope and date again replaces that version. Scope defaults to the whole org.',
);
doc(
  'post',
  '/api/hr/policies/{type}/reset',
  'Back to the default, from today',
  { params: hrPolicyParamsSchema },
  { 200: okResponse('The policy', hrPolicySchema), 403: denied },
);
doc(
  'delete',
  '/api/hr/policies/{type}/versions',
  'Remove one dated version',
  { params: hrPolicyParamsSchema, query: deleteHrPolicyVersionQuerySchema },
  { 200: okResponse('The policy', hrPolicySchema), 403: denied, 404: errorResponse('No such version') },
);
doc(
  'get',
  '/api/hr/employees/{userId}/profile',
  "A person's HR profile (joining, probation, statutory ids, bank). Own, or anyone with Employees access",
  { params: employeeProfileParamsSchema },
  { 200: okResponse('The profile', employeeProfileSchema), 403: denied, 404: errorResponse('No such staff member') },
);
doc(
  'put',
  '/api/hr/employees/{userId}/profile',
  "Change a person's HR profile (Employees: edit)",
  { params: employeeProfileParamsSchema, body: json(updateEmployeeProfileBodySchema) },
  {
    200: okResponse('The profile', employeeProfileSchema),
    400: errorResponse('A value that is not valid'),
    409: errorResponse('Employee code already used'),
  },
  'Send only what changes; null clears a field. Setting a joining date fills the probation end from the probation policy unless one is set.',
);
doc('get', '/api/hr/audit', 'Who changed what in HR (HR settings: view)', { query: hrAuditQuerySchema }, {
  200: okResponse('Newest first', zod.array(hrAuditEntrySchema)),
  403: denied,
});

export interface HrSettingsUseCases {
  list: ListHrPoliciesUseCase;
  save: SaveHrPolicyUseCase;
  reset: ResetHrPolicyUseCase;
  deleteVersion: DeleteHrPolicyVersionUseCase;
  profiles: EmployeeProfileUseCases;
  audit: ListHrAuditUseCase;
}

function actor(req: Request) {
  if (!req.user) throw AppError.unauthenticated();
  return req.user;
}
const typeOf = (req: Request) => String(req.params['type']) as HrPolicyType;

export function buildHrSettingsRouter(uc: HrSettingsUseCases): Router {
  const router = Router();
  router.use(authenticate);
  const view = requireSection('hrSettings');
  const edit = requireSection('hrSettings', 'EDIT');
  const params = validate({ params: hrPolicyParamsSchema });

  const h = (fn: (req: Request) => Promise<unknown>, message = 'OK'): RequestHandler =>
    asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));

  router.get('/policies', view, h(() => uc.list.execute()));
  router.put(
    '/policies/:type',
    edit,
    params,
    validate({ body: saveHrPolicyBodySchema }),
    h((req) => uc.save.execute(actor(req).sub, typeOf(req), req.body), 'Saved.'),
  );
  router.post('/policies/:type/reset', edit, params, h((req) => uc.reset.execute(actor(req).sub, typeOf(req)), 'Back to the default from today.'));
  router.delete(
    '/policies/:type/versions',
    edit,
    params,
    validate({ query: deleteHrPolicyVersionQuerySchema }),
    h((req) => {
      const q = req.query as unknown as zod.infer<typeof deleteHrPolicyVersionQuerySchema>;
      const scope: HrScopeDto = { level: q.level, ref: q.level === 'ORG' ? null : (q.ref ?? '') };
      return uc.deleteVersion.execute(actor(req).sub, typeOf(req), scope, q.effectiveFrom);
    }, 'Removed.'),
  );

  const profileParams = validate({ params: employeeProfileParamsSchema });
  router.get(
    '/employees/:userId/profile',
    profileParams,
    h((req) => {
      const u = actor(req);
      // Bank and statutory ids: only people who manage every employee, or the person themselves.
      const canViewAll = can(u.role, 'employees', 'VIEW') && permission(u.role, 'employees').scope === 'ALL';
      return uc.profiles.get({ id: u.sub, canViewAll }, String(req.params['userId']));
    }),
  );
  router.put(
    '/employees/:userId/profile',
    requireSection('employees', 'EDIT'),
    profileParams,
    validate({ body: updateEmployeeProfileBodySchema }),
    h((req) => uc.profiles.update(actor(req).sub, String(req.params['userId']), req.body), 'Profile saved.'),
  );

  router.get(
    '/audit',
    view,
    validate({ query: hrAuditQuerySchema }),
    h((req) => uc.audit.execute(req.query as unknown as zod.infer<typeof hrAuditQuerySchema>)),
  );
  return router;
}
