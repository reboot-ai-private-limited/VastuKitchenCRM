import type { Request, RequestHandler, Router } from 'express';
import { z } from 'zod';
import {
  employeeDocumentParamsSchema,
  employeeDocumentSchema,
  onboardingParamsSchema,
  registerDocumentBodySchema,
  uploadTicketSchema,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { can, permission } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { EmployeeDocumentUseCases } from '../application/usecases/employeeDocuments.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'post' | 'delete', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>, description?: string) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Documents'], security, summary, ...(description ? { description } : {}), ...(request ? { request } : {}), responses } as never);

doc('get', '/api/hr/employees/{userId}/documents', "A person's documents (own, or Employees: view)", { params: onboardingParamsSchema }, { 200: okResponse('Newest first', z.array(employeeDocumentSchema)) });
doc('post', '/api/hr/employees/{userId}/documents/ticket', 'A ticket to upload one document (Employees: edit)', { params: onboardingParamsSchema }, { 200: okResponse('Upload ticket', uploadTicketSchema) },
  'Upload the file with the ticket, then register it with POST …/documents. PDF or photo, 10 MB at most.');
doc('post', '/api/hr/employees/{userId}/documents', 'Register an uploaded document (Employees: edit)', { params: onboardingParamsSchema, body: json(registerDocumentBodySchema) }, { 200: okResponse('The document', employeeDocumentSchema), 400: errorResponse('Wrong type, too large, or not uploaded for this person') });
doc('delete', '/api/hr/employees/{userId}/documents/{id}', 'Remove a document (Employees: edit)', { params: employeeDocumentParamsSchema }, { 200: okResponse('Removed', z.object({})), 404: errorResponse('No such document') });

export function addHrDocumentRoutes(router: Router, uc: EmployeeDocumentUseCases): void {
  const viewer = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    const u = req.user;
    return {
      id: u.sub,
      canViewAll: can(u.role, 'employees', 'VIEW') && permission(u.role, 'employees').scope === 'ALL',
      canEdit: can(u.role, 'employees', 'EDIT') && permission(u.role, 'employees').scope === 'ALL',
    };
  };
  const h = (fn: (req: Request) => Promise<unknown>, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const uid = (req: Request) => String(req.params['userId']);

  router.get('/employees/:userId/documents', validate({ params: onboardingParamsSchema }), h((req) => uc.list(viewer(req), uid(req))));
  router.post('/employees/:userId/documents/ticket', validate({ params: onboardingParamsSchema }), h((req) => uc.ticket(viewer(req), uid(req))));
  router.post('/employees/:userId/documents', validate({ params: onboardingParamsSchema, body: registerDocumentBodySchema }), h((req) => uc.add(viewer(req), uid(req), req.body), 'Document saved.'));
  router.delete(
    '/employees/:userId/documents/:id',
    validate({ params: employeeDocumentParamsSchema }),
    h(async (req) => {
      await uc.remove(viewer(req), uid(req), String(req.params['id']));
      return {};
    }, 'Document removed.'),
  );
}
