import type { Request, RequestHandler, Router } from 'express';
import type { z } from 'zod';
import { z as zod } from 'zod';
import {
  cancelExitBodySchema,
  confirmProbationBodySchema,
  extendProbationBodySchema,
  lifecycleAlertSchema,
  lifecycleParamsSchema,
  payrollRunDetailSchema,
  personLifecycleSchema,
  startExitBodySchema,
  transferDepartmentBodySchema,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { LifecycleUseCases } from '../application/usecases/lifecycle.usecases.js';
import type { PayrollUseCases } from '../application/usecases/payroll.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'post', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>, description?: string) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Lifecycle'], security, summary, ...(description ? { description } : {}), ...(request ? { request } : {}), responses } as never);

const person = okResponse("The person's employment timeline", personLifecycleSchema);
const params = { params: lifecycleParamsSchema };
doc('get', '/api/hr/lifecycle/alerts', 'Probations and contracts ending, people leaving (Employees: view)', undefined, { 200: okResponse('Soonest first', zod.array(lifecycleAlertSchema)) });
doc('get', '/api/hr/employees/{userId}/lifecycle', 'Status, dates and timeline (Employees: view)', params, { 200: person });
doc('post', '/api/hr/employees/{userId}/lifecycle/transfer', 'Transfer an employee to another department', { ...params, body: json(transferDepartmentBodySchema) }, { 200: person });
doc('post', '/api/hr/employees/{userId}/lifecycle/confirm', 'Confirm after probation (Employees: edit)', { ...params, body: json(confirmProbationBodySchema) }, { 200: person, 409: errorResponse('Already confirmed') });
doc('post', '/api/hr/employees/{userId}/lifecycle/extend-probation', 'Extend probation to a new date, with a reason', { ...params, body: json(extendProbationBodySchema) }, { 200: person });
doc('post', '/api/hr/employees/{userId}/lifecycle/exit', 'Start an exit: resignation, last working day, reason', { ...params, body: json(startExitBodySchema) }, { 200: person },
  'They serve notice until the last working day; regular payroll stops paying them from that month, and their final settlement pays the rest.');
doc('post', '/api/hr/employees/{userId}/lifecycle/cancel-exit', 'Withdraw a resignation (before a settlement is started)', { ...params, body: json(cancelExitBodySchema) }, { 200: person });
doc('post', '/api/hr/employees/{userId}/lifecycle/settlement', 'Start (or open) the full and final settlement (Salary: edit)', params, { 200: okResponse('The settlement run', payrollRunDetailSchema) },
  'One payslip: pay up to the last working day, leave paid out on exit, gratuity after 5 years, notice not served. Finalizing it marks them exited and switches their login off.');

export function addHrLifecycleRoutes(router: Router, uc: LifecycleUseCases, payroll: PayrollUseCases): void {
  const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    return req.user.sub;
  };
  const h = (fn: (req: Request) => Promise<unknown>, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const view = requireSection('employees');
  const edit = requireSection('employees', 'EDIT');
  const p = validate({ params: lifecycleParamsSchema });
  const user = (req: Request) => String(req.params['userId']);

  router.get('/lifecycle/alerts', view, h(() => uc.alerts()));
  router.get('/employees/:userId/lifecycle', view, p, h((req) => uc.person(user(req))));
  router.post('/employees/:userId/lifecycle/transfer', edit, p, validate({ body: transferDepartmentBodySchema }), h((req) => uc.transfer(actor(req), user(req), req.body), 'Department changed.'));
  router.post('/employees/:userId/lifecycle/confirm', edit, p, validate({ body: confirmProbationBodySchema }), h((req) => uc.confirm(actor(req), user(req), req.body.date, req.body.note), 'Confirmed.'));
  router.post('/employees/:userId/lifecycle/extend-probation', edit, p, validate({ body: extendProbationBodySchema }), h((req) => uc.extend(actor(req), user(req), req.body.probationEndsOn, req.body.reason), 'Probation extended.'));
  router.post('/employees/:userId/lifecycle/exit', edit, p, validate({ body: startExitBodySchema }), h((req) => uc.startExit(actor(req), user(req), req.body), 'Exit started.'));
  router.post('/employees/:userId/lifecycle/cancel-exit', edit, p, validate({ body: cancelExitBodySchema }), h((req) => uc.cancelExit(actor(req), user(req), req.body.reason), 'Exit withdrawn.'));
  router.post('/employees/:userId/lifecycle/settlement', requireSection('salary', 'EDIT'), p, h((req) => payroll.createSettlement(actor(req), user(req)), 'Settlement worked out.'));
}
