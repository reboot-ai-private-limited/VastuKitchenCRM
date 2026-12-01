import type { Request, RequestHandler, Router } from 'express';
import type { z } from 'zod';
import { z as zod } from 'zod';
import { createLoanBodySchema, loanParamsSchema, loanSchema, loansQuerySchema, updateLoanBodySchema } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { can, permission, requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { LoanUseCases } from '../application/usecases/loan.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'post' | 'patch', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Loans'], security, summary, ...(request ? { request } : {}), responses } as never);

doc('get', '/api/hr/loans', 'Loans and advances: everyone’s (Salary: view all) or my own', { query: loansQuerySchema }, { 200: okResponse('Newest first', zod.array(loanSchema)) });
doc('post', '/api/hr/loans', 'Give a loan or salary advance, recovered from payroll (Salary: edit)', { body: json(createLoanBodySchema) }, { 200: okResponse('The loan', loanSchema) });
doc('patch', '/api/hr/loans/{id}', 'Change the monthly recovery, pause months, or close it early (Salary: edit)', { params: loanParamsSchema, body: json(updateLoanBodySchema) }, { 200: okResponse('The loan', loanSchema) });

export function addHrLoanRoutes(router: Router, uc: LoanUseCases): void {
  const viewer = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    const u = req.user;
    return { id: u.sub, canViewAll: can(u.role, 'salary', 'VIEW') && permission(u.role, 'salary').scope === 'ALL' };
  };
  const h = (fn: (req: Request) => Promise<unknown>, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const edit = requireSection('salary', 'EDIT');
  router.get('/loans', validate({ query: loansQuerySchema }), h((req) => uc.list(viewer(req), req.query as unknown as zod.infer<typeof loansQuerySchema>)));
  router.post('/loans', edit, validate({ body: createLoanBodySchema }), h((req) => uc.create(viewer(req).id, req.body), 'Loan added.'));
  router.patch('/loans/:id', edit, validate({ params: loanParamsSchema, body: updateLoanBodySchema }), h((req) => uc.update(viewer(req).id, String(req.params['id']), req.body), 'Loan saved.'));
}
