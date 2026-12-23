import type { Request, RequestHandler, Router } from 'express';
import type { z } from 'zod';
import { z as zod } from 'zod';
import {
  createExpenseBodySchema,
  decideExpenseBodySchema,
  expenseConfigSchema,
  expenseParamsSchema,
  expensePayModeBodySchema,
  expenseSchema,
  expensesQuerySchema,
  expenseTicketBodySchema,
  payExpenseBodySchema,
  uploadTicketSchema,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { can, permission } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { ExpenseUseCases, ExpenseViewer } from '../application/usecases/expense.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'post', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>, description?: string) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Expenses'], security, summary, ...(description ? { description } : {}), ...(request ? { request } : {}), responses } as never);

const claim = okResponse('The claim', expenseSchema);
doc('get', '/api/hr/expenses/config', 'Whether claims are on, when a proof is needed, and whether I may add for others', undefined, { 200: okResponse('Config', expenseConfigSchema) });
doc('get', '/api/hr/expenses', 'My claims, the ones I may decide (`inbox`), or all (`all`)', { query: expensesQuerySchema }, { 200: okResponse('Newest first', zod.array(expenseSchema)) });
doc('post', '/api/hr/expenses/ticket', 'A ticket to upload one proof (photo or PDF, 10 MB at most)', { body: json(expenseTicketBodySchema) }, { 200: okResponse('Upload ticket', uploadTicketSchema) });
doc('post', '/api/hr/expenses', 'Add a claim: mine, or (HR) for someone else, which is approved at once', { body: json(createExpenseBodySchema) }, { 200: claim, 400: errorResponse('Switched off, future date, or proof missing') });
doc('post', '/api/hr/expenses/{id}/decide', 'Approve or reject (team lead of the same role, or HR; never your own)', { params: expenseParamsSchema, body: json(decideExpenseBodySchema) }, { 200: claim, 409: errorResponse('Already decided') });
doc('post', '/api/hr/expenses/{id}/cancel', 'Cancel: my pending claim; HR any unpaid one', { params: expenseParamsSchema }, { 200: claim, 409: errorResponse('Paid or on a finalized payslip') });
doc('post', '/api/hr/expenses/{id}/pay-mode', 'Pay it with salary, or separately (Salary: edit all)', { params: expenseParamsSchema, body: json(expensePayModeBodySchema) }, { 200: claim });
doc('post', '/api/hr/expenses/{id}/pay', 'Record that it was paid separately (Salary: edit all)', { params: expenseParamsSchema, body: json(payExpenseBodySchema) }, { 200: claim, 409: errorResponse('Already paid, or on a finalized payslip') });

/** Adds the expense routes to the `/api/hr` router (already authenticated). */
export function addHrExpenseRoutes(router: Router, uc: ExpenseUseCases): void {
  const viewer = (req: Request): ExpenseViewer => {
    if (!req.user) throw AppError.unauthenticated();
    const u = req.user;
    if (u.role === 'CUSTOMER') throw AppError.forbidden();
    const all = (section: 'salary' | 'leave', level: 'VIEW' | 'EDIT') => can(u.role, section, level) && permission(u.role, section).scope === 'ALL';
    return {
      id: u.sub,
      role: u.role,
      isLead: u.isLead,
      canViewAll: all('salary', 'VIEW') || all('leave', 'VIEW'),
      canApproveAll: all('salary', 'EDIT') || all('leave', 'EDIT'),
      canPayAll: all('salary', 'EDIT'),
    };
  };
  const h = (fn: (req: Request) => Promise<unknown>, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const id = (req: Request) => String(req.params['id']);
  const params = validate({ params: expenseParamsSchema });

  router.get('/expenses/config', h((req) => uc.config(viewer(req))));
  router.get('/expenses', validate({ query: expensesQuerySchema }), h((req) => uc.list(viewer(req), (req.query as unknown as zod.infer<typeof expensesQuerySchema>).view)));
  router.post('/expenses/ticket', validate({ body: expenseTicketBodySchema }), h((req) => uc.ticket(viewer(req), req.body.userId)));
  router.post('/expenses', validate({ body: createExpenseBodySchema }), h((req) => uc.create(viewer(req), req.body), 'Claim added.'));
  router.post('/expenses/:id/decide', params, validate({ body: decideExpenseBodySchema }), h((req) => uc.decide(viewer(req), id(req), req.body.decision, req.body.note), 'Decided.'));
  router.post('/expenses/:id/cancel', params, h((req) => uc.cancel(viewer(req), id(req)), 'Cancelled.'));
  router.post('/expenses/:id/pay-mode', params, validate({ body: expensePayModeBodySchema }), h((req) => uc.setPayMode(viewer(req), id(req), req.body.payMode), 'Saved.'));
  router.post('/expenses/:id/pay', params, validate({ body: payExpenseBodySchema }), h((req) => uc.pay(viewer(req), id(req), req.body.paidOn, req.body.reference), 'Marked paid.'));
}
