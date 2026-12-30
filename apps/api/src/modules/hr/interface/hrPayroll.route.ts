import type { Request, RequestHandler, Router } from 'express';
import type { z } from 'zod';
import { z as zod } from 'zod';
import {
  addAdjustmentBodySchema,
  adjustmentParamsSchema,
  setLoanRecoveryBodySchema,
  createPayrollRunBodySchema,
  markPaidBodySchema,
  myPayslipParamsSchema,
  myPayslipsSchema,
  payrollExportParamsSchema,
  payrollRunDetailSchema,
  payrollRunParamsSchema,
  payrollRunSchema,
  payslipParamsSchema,
  payslipSchema,
  reopenPayrollBodySchema,
  finalizePayrollBodySchema,
  reopenPayslipParamsSchema,
  setPayslipDaysBodySchema,
  setOvertimePlanBodySchema,
  overtimeDecisionBodySchema,
  overtimeDecisionBulkBodySchema,
  overtimeDecisionResultSchema,
  overtimeHistorySchema,
  payslipEmailsSchema,
  sendPayslipEmailsBodySchema,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { can, permission, requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { PayrollUseCases } from '../application/usecases/payroll.usecases.js';
import type { PayslipMailUseCases } from '../application/usecases/payslipMail.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'post' | 'put' | 'delete', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>, description?: string) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Payroll'], security, summary, ...(description ? { description } : {}), ...(request ? { request } : {}), responses } as never);

const run = okResponse('The run with its payslips', payrollRunDetailSchema);
const locked = errorResponse('Finalized (only an Admin can reopen)');
doc('get', '/api/hr/payroll/runs', 'Payroll runs, newest month first (Salary: view)', undefined, { 200: okResponse('Runs', zod.array(payrollRunSchema)) });
doc('post', '/api/hr/payroll/runs', 'Start the payroll for a month (Salary: edit)', { body: json(createPayrollRunBodySchema) }, { 200: run, 409: errorResponse('Already a run for that month') },
  'Works out every payslip from the day ledger (paid days, loss of pay), each person’s salary in force at the month end, back pay for salaries dated into months already paid, and leave paid out at a year end.');
doc('get', '/api/hr/payroll/runs/{id}', 'A run with every payslip (Salary: view)', { params: payrollRunParamsSchema }, { 200: run });
doc('post', '/api/hr/payroll/runs/{id}/recalculate', 'Work the draft out again from the latest records; adjustments made by hand are kept', { params: payrollRunParamsSchema }, { 200: run, 409: locked });
doc('post', '/api/hr/payroll/runs/{id}/payslips/{userId}/adjustments', 'Add a one-time earning or deduction to a payslip (bonus, advance recovery…)', { params: payslipParamsSchema, body: json(addAdjustmentBodySchema) }, { 200: run, 409: locked });
doc('put', '/api/hr/payroll/runs/{id}/payslips/{userId}/loans/{adjustmentId}', 'Set how much of a loan or advance is taken this month (0 up to what is owed and what the pay can carry)', { params: adjustmentParamsSchema, body: json(setLoanRecoveryBodySchema) }, { 200: run, 409: locked });
doc('delete', '/api/hr/payroll/runs/{id}/payslips/{userId}/adjustments/{adjustmentId}', 'Remove an adjustment made by hand', { params: adjustmentParamsSchema }, { 200: run, 409: locked });
doc('put', '/api/hr/payroll/runs/{id}/payslips/{userId}/days', 'Edit a person’s days of the draft month by hand (Salary: edit)', { params: payslipParamsSchema, body: json(setPayslipDaysBodySchema) }, { 200: run, 400: errorResponse('A date outside the month, a date twice, or attendance not tracked'), 409: locked },
  'Replaces the person’s earlier edits. Each edit can change the status, the in and out times and the overtime of one date; what is left out keeps what the attendance records say. Loss of pay and overtime are worked out again from the result, the edits survive “recalculate”, and each save is recorded in the HR history.');
doc('put', '/api/hr/payroll/runs/{id}/payslips/{userId}/overtime', 'Hold some of this month\'s overtime back (due) and pay dues of earlier months now (Salary: edit)', { params: payslipParamsSchema, body: json(setOvertimePlanBodySchema) }, { 200: run, 409: locked });
doc('put', '/api/hr/payroll/overtime/{userId}/decision', 'HR\'s overtime choice for one person and month: hold back, pay, pay earlier dues (Salary: edit)', { params: zod.object({ userId: zod.string() }), body: json(overtimeDecisionBodySchema) }, { 200: okResponse('Saved, or why not', zod.object({ saved: zod.boolean(), reason: zod.string().nullable() })), 409: locked },
  'Saved for the person and month; a draft payslip is worked out again with it, and later payroll runs read it. Only for people whose setting allows overtime.');
doc('post', '/api/hr/payroll/overtime/decisions', 'The same choice for several people: pay all, hold all back, pay dues (Salary: edit)', { body: json(overtimeDecisionBulkBodySchema) }, { 200: okResponse('How many were saved, and who was skipped', overtimeDecisionResultSchema), 409: locked });
doc('get', '/api/hr/payroll/overtime/{userId}/history', 'One person\'s overtime history: day edits, choices, paid and held back (Salary: view)', { params: zod.object({ userId: zod.string() }) }, { 200: okResponse('Newest first', overtimeHistorySchema) });
doc('post', '/api/hr/payroll/runs/{id}/finalize', 'Finalize some people (userIds) or everyone who is ready: their payslips become visible to them and their own days, leave and overtime for the month freeze', { params: payrollRunParamsSchema, body: json(finalizePayrollBodySchema) }, { 200: run });
doc('post', '/api/hr/payroll/runs/{id}/payslips/{userId}/refresh', 'Work one person’s draft out again from attendance', { params: reopenPayslipParamsSchema }, { 200: run });
doc('post', '/api/hr/payroll/runs/{id}/payslips/{userId}/reopen', 'Take one person’s finalized payslip back to a draft, with a reason (Admin only)', { params: reopenPayslipParamsSchema, body: json(reopenPayrollBodySchema) }, { 200: run, 403: errorResponse('Admin only') });
doc('post', '/api/hr/payroll/runs/{id}/reopen', 'Back to draft, with a reason (Admin only, unpaid runs only. Later finalized months restrict regular payroll)', { params: payrollRunParamsSchema, body: json(reopenPayrollBodySchema) }, { 200: run, 403: errorResponse('Admin only') });
doc('post', '/api/hr/payroll/runs/{id}/paid', 'Mark finalized payslips paid (some people or all)', { params: payrollRunParamsSchema, body: json(markPaidBodySchema) }, { 200: run });
doc('get', '/api/hr/payroll/runs/{id}/export/{kind}', 'Download: salary register, bank transfer, EPF ECR, ESI or professional tax', { params: payrollExportParamsSchema }, {
  200: { description: 'A file', content: { 'text/csv': { schema: zod.string() }, 'text/plain': { schema: zod.string() } } },
});
doc('get', '/api/hr/payroll/runs/{id}/emails', 'Where each finalized payslip’s email stands (Salary: view)', { params: payrollRunParamsSchema }, { 200: okResponse('One row per finalized payslip', payslipEmailsSchema) });
doc('post', '/api/hr/payroll/runs/{id}/emails', 'Send payslip emails: the people named, or everyone not yet reached (Salary: edit)', { params: payrollRunParamsSchema, body: json(sendPayslipEmailsBodySchema) }, { 200: okResponse('Queued', payslipEmailsSchema), 400: errorResponse('Email not set up, or nothing to send') },
  'Finalizing queues these by itself. Sending happens after the answer; ask again with GET to see the outcome.');
doc('get', '/api/hr/payslips/me', 'My payslips (finalized months)', undefined, { 200: okResponse('Newest first', myPayslipsSchema) });
doc('get', '/api/hr/payroll/people/{userId}/payslips', 'One person\'s finalized payslips, newest first (Salary: view)', undefined, { 200: okResponse('Newest first', myPayslipsSchema) });
doc('get', '/api/hr/payslips/{id}', 'One payslip: my own once finalized, or anyone’s with Salary: view all', { params: myPayslipParamsSchema }, { 200: okResponse('The payslip', payslipSchema), 404: errorResponse('Not found') });

export function addHrPayrollRoutes(router: Router, uc: PayrollUseCases, mail: PayslipMailUseCases): void {
  const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    return req.user;
  };
  const h = (fn: (req: Request) => Promise<unknown>, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const view = requireSection('salary');
  const edit = requireSection('salary', 'EDIT');
  const id = (req: Request) => String(req.params['id']);
  const runParams = validate({ params: payrollRunParamsSchema });

  router.get('/payroll/runs', view, h(() => uc.list()));
  router.post('/payroll/runs', edit, validate({ body: createPayrollRunBodySchema }), h((req) => uc.create(actor(req).sub, req.body.month), 'Payroll worked out.'));
  router.get('/payroll/runs/:id', view, runParams, h((req) => uc.detail(id(req))));
  router.post('/payroll/runs/:id/recalculate', edit, runParams, h((req) => uc.recalculate(actor(req).sub, id(req)), 'Worked out again.'));
  router.post(
    '/payroll/runs/:id/payslips/:userId/adjustments',
    edit,
    validate({ params: payslipParamsSchema, body: addAdjustmentBodySchema }),
    h((req) => uc.addAdjustment(actor(req).sub, id(req), String(req.params['userId']), req.body), 'Added.'),
  );
  router.delete(
    '/payroll/runs/:id/payslips/:userId/adjustments/:adjustmentId',
    edit,
    validate({ params: adjustmentParamsSchema }),
    h((req) => uc.removeAdjustment(actor(req).sub, id(req), String(req.params['userId']), String(req.params['adjustmentId'])), 'Removed.'),
  );
  router.put(
    '/payroll/runs/:id/payslips/:userId/loans/:adjustmentId',
    edit,
    validate({ params: adjustmentParamsSchema, body: setLoanRecoveryBodySchema }),
    h((req) => uc.setLoanRecovery(actor(req).sub, id(req), String(req.params['userId']), String(req.params['adjustmentId']), req.body), 'Saved.'),
  );
  router.put(
    '/payroll/runs/:id/payslips/:userId/days',
    edit,
    validate({ params: payslipParamsSchema, body: setPayslipDaysBodySchema }),
    h((req) => uc.setDays(actor(req).sub, id(req), String(req.params['userId']), req.body), 'Days saved.'),
  );
  router.put(
    '/payroll/runs/:id/payslips/:userId/overtime',
    edit,
    validate({ params: payslipParamsSchema, body: setOvertimePlanBodySchema }),
    h((req) => uc.setOvertimePlan(actor(req).sub, id(req), String(req.params['userId']), req.body), 'Overtime saved.'),
  );
  router.put(
    '/payroll/overtime/:userId/decision',
    edit,
    validate({ body: overtimeDecisionBodySchema }),
    h((req) => uc.decideOvertime(actor(req).sub, String(req.params['userId']), req.body), 'Overtime saved.'),
  );
  router.post('/payroll/overtime/decisions', edit, validate({ body: overtimeDecisionBulkBodySchema }), h((req) => uc.decideOvertimeMany(actor(req).sub, req.body), 'Overtime saved.'));
  router.get('/payroll/overtime/:userId/history', view, h((req) => uc.overtimeHistory(String(req.params['userId']))));
  router.post('/payroll/runs/:id/finalize', edit, runParams, validate({ body: finalizePayrollBodySchema }), h((req) => uc.finalize(actor(req).sub, id(req), req.body.userIds, req.body.zeroReason), 'Finalized.'));
  router.post('/payroll/runs/:id/payslips/:userId/refresh', edit, validate({ params: reopenPayslipParamsSchema }), h((req) => uc.refreshPerson(actor(req).sub, id(req), String(req.params.userId)), 'Worked out again.'));
  router.post('/payroll/runs/:id/payslips/:userId/reopen', edit, validate({ params: reopenPayslipParamsSchema, body: reopenPayrollBodySchema }), h((req) => uc.reopenPerson({ id: actor(req).sub, role: actor(req).role }, id(req), String(req.params.userId), req.body.reason), 'Reopened.'));
  router.post('/payroll/runs/:id/reopen', edit, runParams, validate({ body: reopenPayrollBodySchema }), h((req) => uc.reopen({ id: actor(req).sub, role: actor(req).role }, id(req), req.body.reason), 'Reopened.'));
  router.post('/payroll/runs/:id/paid', edit, runParams, validate({ body: markPaidBodySchema }), h((req) => uc.markPaid(actor(req).sub, id(req), req.body.paidOn, req.body.reference, req.body.userIds), 'Marked paid.'));
  router.get(
    '/payroll/runs/:id/export/:kind',
    view,
    validate({ params: payrollExportParamsSchema }),
    asyncHandler(async (req, res) => {
      const file = await uc.export(id(req), req.params['kind'] as 'register');
      res.setHeader('Content-Type', `${file.contentType}; charset=utf-8`);
      res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(file.body);
    }),
  );

  router.get('/payroll/runs/:id/emails', view, runParams, h((req) => mail.status(id(req))));
  router.post('/payroll/runs/:id/emails', edit, runParams, validate({ body: sendPayslipEmailsBodySchema }), h((req) => mail.send(id(req), req.body.userIds), 'Sending.'));
  router.get('/payslips/me', h((req) => uc.myPayslips(actor(req).sub)));
  router.get('/payroll/people/:userId/payslips', view, h((req) => uc.myPayslips(String(req.params['userId']))));
  router.get(
    '/payslips/:id',
    validate({ params: myPayslipParamsSchema }),
    h((req) => {
      const u = actor(req);
      const all = can(u.role, 'salary', 'VIEW') && permission(u.role, 'salary').scope === 'ALL';
      return uc.payslip({ id: u.sub, canViewAll: all }, id(req));
    }),
  );
}
