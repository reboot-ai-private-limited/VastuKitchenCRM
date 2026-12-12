import { Router, type Request, type RequestHandler } from 'express';
import type { z } from 'zod';
import {
  deleteHrPolicyVersionQuerySchema,
  employeeCodeConfigSchema,
  nextEmployeeCodeSchema,
  employeeProfileParamsSchema,
  employeeProfileSchema,
  hrAuditEntrySchema,
  hrAuditQuerySchema,
  hrPolicyExplainQuerySchema,
  hrPolicyExplainSchema,
  hrPolicyParamsSchema,
  hrPolicyPreviewSchema,
  hrPolicySchema,
  saveHrPolicyBodySchema,
  updateEmployeeProfileBodySchema,
  employeeSalarySchema,
  reapplyBodySchema,
  reapplyResultSchema,
  salaryBreakdownSchema,
  salaryPresetSchema,
  salaryPreviewBodySchema,
  salaryRevisionParamsSchema,
  salaryTemplateParamsSchema,
  salaryTemplateSchema,
  saveSalaryTemplateBodySchema,
  setEmployeeSalaryBodySchema,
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
  PolicyInsightUseCases,
  EmployeeProfileUseCases,
  ListHrAuditUseCase,
  ListHrPoliciesUseCase,
  ResetHrPolicyUseCase,
  SaveHrPolicyUseCase,
} from '../application/usecases/hrSettings.usecases.js';
import type { EmployeeCodeUseCases } from '../application/usecases/employeeCode.usecases.js';
import type { SalaryStructureUseCases } from '../application/usecases/salaryStructure.usecases.js';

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
  'get',
  '/api/hr/policies/{type}/explain',
  'Which rule applies to one person on a date, and why',
  { params: hrPolicyParamsSchema, query: hrPolicyExplainQuerySchema },
  { 200: okResponse('The value, the version that decided it and every scope looked at', hrPolicyExplainSchema), 404: errorResponse('No such staff member') },
  'Most specific first: the person, their role, employment type, then the company; the first with a version in force wins.',
);
doc(
  'post',
  '/api/hr/policies/{type}/preview',
  'Who a rule would change, before saving it',
  { params: hrPolicyParamsSchema, body: json(saveHrPolicyBodySchema) },
  { 200: okResponse('People whose value would change, with before and after', hrPolicyPreviewSchema), 400: errorResponse('A value that is not valid') },
  'Same body as saving. Nothing is stored.',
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
doc('get', '/api/hr/employee-code', 'How employee codes are made: prefix and number width', undefined, { 200: okResponse('The format', employeeCodeConfigSchema) });
doc('put', '/api/hr/employee-code', 'Change the employee-code format (HR settings: edit)', { body: json(employeeCodeConfigSchema) }, { 200: okResponse('The format', employeeCodeConfigSchema), 403: denied });
doc('get', '/api/hr/employee-code/next', 'The next free employee code, to suggest when adding someone (Employees: edit)', undefined, { 200: okResponse('The code', nextEmployeeCodeSchema), 403: denied });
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

const S = 'HR / Salary structure';
const sdoc = (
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
    tags: [S],
    security,
    summary,
    ...(description ? { description } : {}),
    ...(request ? { request } : {}),
    responses,
  } as never);

const bad = errorResponse('A structure that does not work (the message says why)');
sdoc('get', '/api/hr/salary/presets', 'Starting structures for the setup wizard', undefined, {
  200: okResponse('Presets', zod.array(salaryPresetSchema)),
});
sdoc('get', '/api/hr/salary/current', 'Each person\'s monthly gross in force today, by user id (HR settings or Salary: view)', undefined, { 200: okResponse('Rupees by user id', zod.record(zod.string(), zod.number())) });
sdoc('get', '/api/hr/salary/templates', 'Salary templates (HR settings or Salary: view)', undefined, {
  200: okResponse('Templates, active first', zod.array(salaryTemplateSchema)),
});
sdoc('post', '/api/hr/salary/templates', 'Create a salary template (HR settings: edit)', { body: json(saveSalaryTemplateBodySchema) }, {
  200: okResponse('The template', salaryTemplateSchema),
  400: bad,
  409: errorResponse('Name already used'),
});
sdoc(
  'put',
  '/api/hr/salary/templates/{id}',
  'Change a salary template (HR settings: edit)',
  { params: salaryTemplateParamsSchema, body: json(saveSalaryTemplateBodySchema) },
  { 200: okResponse('The template', salaryTemplateSchema), 400: bad, 404: errorResponse('No such template') },
  'Salaries already set keep their figures until the template is re-applied.',
);
sdoc(
  'post',
  '/api/hr/salary/preview',
  'Work out a breakdown for a CTC without saving',
  { body: json(salaryPreviewBodySchema) },
  { 200: okResponse('Monthly and annual breakdown, each line explained', salaryBreakdownSchema), 400: bad },
);
sdoc(
  'post',
  '/api/hr/salary/templates/{id}/reapply/preview',
  'Who a re-apply would change, and how (Salary: edit)',
  { params: salaryTemplateParamsSchema, body: json(reapplyBodySchema) },
  { 200: okResponse('Before and after per person', reapplyResultSchema) },
);
sdoc(
  'post',
  '/api/hr/salary/templates/{id}/reapply',
  'Re-apply the template from a date (Salary: edit)',
  { params: salaryTemplateParamsSchema, body: json(reapplyBodySchema) },
  { 200: okResponse('What was applied', reapplyResultSchema) },
  'Saves a new salary revision from that date for each person whose figures change. People whose structure no longer fits their CTC are listed with the problem and left as they are.',
);
sdoc(
  'get',
  '/api/hr/employees/{userId}/salary',
  "A person's CTC in force and every dated change. Own, or Salary: view (all)",
  { params: employeeProfileParamsSchema },
  { 200: okResponse('Salary', employeeSalarySchema) },
);
sdoc(
  'put',
  '/api/hr/employees/{userId}/salary',
  "Set a person's CTC from a date (Salary: edit)",
  { params: employeeProfileParamsSchema, body: json(setEmployeeSalaryBodySchema) },
  { 200: okResponse('Salary', employeeSalarySchema), 400: bad },
  'The breakdown is worked out with the statutory values of that date and the person’s work state, then frozen. `overrides` replaces one component’s rule for this person only. The same date again replaces that change.',
);
sdoc(
  'delete',
  '/api/hr/employees/{userId}/salary/{revisionId}',
  'Remove one dated salary change (Salary: edit)',
  { params: salaryRevisionParamsSchema },
  { 200: okResponse('Salary', employeeSalarySchema), 404: errorResponse('No such change') },
);

export interface HrSettingsUseCases {
  insight: PolicyInsightUseCases;
  list: ListHrPoliciesUseCase;
  save: SaveHrPolicyUseCase;
  reset: ResetHrPolicyUseCase;
  deleteVersion: DeleteHrPolicyVersionUseCase;
  profiles: EmployeeProfileUseCases;
  audit: ListHrAuditUseCase;
  salary: SalaryStructureUseCases;
  employeeCode: EmployeeCodeUseCases;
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
  router.get('/policies/:type/explain', view, params, validate({ query: hrPolicyExplainQuerySchema }), h((req) => {
    const q = req.query as unknown as zod.infer<typeof hrPolicyExplainQuerySchema>;
    return uc.insight.explain(typeOf(req), q.userId, q.date);
  }));
  router.post('/policies/:type/preview', view, params, validate({ body: saveHrPolicyBodySchema }), h((req) => uc.insight.preview(typeOf(req), req.body)));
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

  // ---- employee code ----
  router.get('/employee-code', view, h(() => uc.employeeCode.get()));
  router.put('/employee-code', edit, validate({ body: employeeCodeConfigSchema }), h((req) => uc.employeeCode.save(req.body), 'Saved.'));
  // Suggested when adding someone, so whoever can add an employee may ask.
  router.get('/employee-code/next', requireSection('employees', 'EDIT'), h(() => uc.employeeCode.next()));

  // ---- salary structure ----
  const sal = uc.salary;
  const viewAll = (u: { role: Parameters<typeof can>[0] }, section: 'salary' | 'employees') =>
    can(u.role, section, 'VIEW') && permission(u.role, section).scope === 'ALL';
  const salaryOrSettings: RequestHandler = (req, _res, next) => {
    const u = actor(req);
    next(can(u.role, 'salary') || can(u.role, 'hrSettings') ? undefined : AppError.forbidden());
  };
  const salaryEdit = requireSection('salary', 'EDIT');
  const tplParams = validate({ params: salaryTemplateParamsSchema });
  const userParams = validate({ params: employeeProfileParamsSchema });

  router.get('/salary/presets', salaryOrSettings, h(async () => sal.presets()));
  router.get('/salary/templates', salaryOrSettings, h(() => sal.listTemplates()));
  router.get('/salary/current', salaryOrSettings, h(() => sal.currentGross()));
  router.post(
    '/salary/templates',
    edit,
    validate({ body: saveSalaryTemplateBodySchema }),
    h((req) => sal.saveTemplate(actor(req).sub, null, req.body), 'Template saved.'),
  );
  router.put(
    '/salary/templates/:id',
    edit,
    tplParams,
    validate({ body: saveSalaryTemplateBodySchema }),
    h((req) => sal.saveTemplate(actor(req).sub, String(req.params['id']), req.body), 'Template saved.'),
  );
  router.post('/salary/preview', salaryOrSettings, validate({ body: salaryPreviewBodySchema }), h((req) => sal.preview(req.body)));
  router.post(
    '/salary/templates/:id/reapply/preview',
    salaryEdit,
    tplParams,
    validate({ body: reapplyBodySchema }),
    h((req) => sal.reapply(actor(req).sub, String(req.params['id']), req.body, true)),
  );
  router.post(
    '/salary/templates/:id/reapply',
    salaryEdit,
    tplParams,
    validate({ body: reapplyBodySchema }),
    h((req) => sal.reapply(actor(req).sub, String(req.params['id']), req.body, false), 'Re-applied.'),
  );
  router.get(
    '/employees/:userId/salary',
    userParams,
    h((req) => {
      const u = actor(req);
      return sal.employeeSalary({ id: u.sub, canViewAll: viewAll(u, 'salary') }, String(req.params['userId']));
    }),
  );
  router.put(
    '/employees/:userId/salary',
    salaryEdit,
    userParams,
    validate({ body: setEmployeeSalaryBodySchema }),
    h((req) => sal.setSalary(actor(req).sub, String(req.params['userId']), req.body), 'Salary saved.'),
  );
  router.delete(
    '/employees/:userId/salary/:revisionId',
    salaryEdit,
    validate({ params: salaryRevisionParamsSchema }),
    h((req) => sal.removeRevision(actor(req).sub, String(req.params['userId']), String(req.params['revisionId'])), 'Removed.'),
  );

  router.get(
    '/audit',
    view,
    validate({ query: hrAuditQuerySchema }),
    h((req) => uc.audit.execute(req.query as unknown as zod.infer<typeof hrAuditQuerySchema>)),
  );
  return router;
}
