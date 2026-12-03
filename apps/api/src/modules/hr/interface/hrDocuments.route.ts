import type { Request, RequestHandler, Router } from 'express';
import { z } from 'zod';
import {
  employeeDocumentParamsSchema,
  employeeDocumentSchema,
  hrDocTypeParamsSchema,
  hrDocTypeSchema,
  saveHrDocTypeBodySchema,
  setDocumentNumberBodySchema,
  onboardingParamsSchema,
  registerDocumentBodySchema,
  uploadTicketSchema,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { can, permission, requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { DocumentTypeUseCases } from '../application/usecases/documentTypes.usecases.js';
import type { EmployeeDocumentUseCases } from '../application/usecases/employeeDocuments.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'post' | 'put' | 'delete', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>, description?: string) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Documents'], security, summary, ...(description ? { description } : {}), ...(request ? { request } : {}), responses } as never);

doc('get', '/api/hr/employees/{userId}/documents', "A person's documents (own, or Employees: view)", { params: onboardingParamsSchema }, { 200: okResponse('One per kind, each with its images', z.array(employeeDocumentSchema)) });
doc('post', '/api/hr/employees/{userId}/documents/ticket', 'A ticket to upload one document (Employees: edit)', { params: onboardingParamsSchema }, { 200: okResponse('Upload ticket', uploadTicketSchema) },
  'Upload the file with the ticket, then register it with POST …/documents. PDF or photo, 10 MB at most.');
doc('post', '/api/hr/employees/{userId}/documents', 'Add an image to a document of a kind from the master list (Employees: edit)', { params: onboardingParamsSchema, body: json(registerDocumentBodySchema) }, { 200: okResponse('The document with all its images', employeeDocumentSchema), 400: errorResponse('Wrong type, too many images, too large, or not uploaded for this person') });
doc('put', '/api/hr/employees/{userId}/documents/number', 'Set or clear the number of a document, e.g. the Aadhaar number (Employees: edit)', { params: onboardingParamsSchema, body: json(setDocumentNumberBodySchema) }, { 200: okResponse('The document', employeeDocumentSchema), 400: errorResponse('Not a valid number for this kind'), 404: errorResponse('Nothing added for it yet') });
doc('get', '/api/hr/document-types', 'The master list of document kinds (any signed-in staff)', undefined, { 200: okResponse('In order', z.array(hrDocTypeSchema)) });
doc('post', '/api/hr/document-types', 'Add a document kind (HR settings: edit)', { body: json(saveHrDocTypeBodySchema) }, { 200: okResponse('The kind', hrDocTypeSchema), 409: errorResponse('Name already used') });
doc('put', '/api/hr/document-types/{id}', 'Change a document kind (HR settings: edit)', { params: hrDocTypeParamsSchema, body: json(saveHrDocTypeBodySchema) }, { 200: okResponse('The kind', hrDocTypeSchema), 404: errorResponse('No such kind') });
doc('delete', '/api/hr/employees/{userId}/documents/{id}', 'Remove a document (Employees: edit)', { params: employeeDocumentParamsSchema }, { 200: okResponse('Removed', z.object({})), 404: errorResponse('No such document') });

export function addHrDocumentRoutes(router: Router, uc: EmployeeDocumentUseCases, kinds: DocumentTypeUseCases): void {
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
  router.put('/employees/:userId/documents/number', validate({ params: onboardingParamsSchema, body: setDocumentNumberBodySchema }), h((req) => uc.setNumber(viewer(req), uid(req), req.body), 'Number saved.'));
  router.get('/document-types', h(() => kinds.list()));
  const settingsEdit = requireSection('hrSettings', 'EDIT');
  const actorId = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    return req.user.sub;
  };
  router.post('/document-types', settingsEdit, validate({ body: saveHrDocTypeBodySchema }), h((req) => kinds.create(actorId(req), req.body), 'Added.'));
  router.put('/document-types/:id', settingsEdit, validate({ params: hrDocTypeParamsSchema, body: saveHrDocTypeBodySchema }), h((req) => kinds.update(actorId(req), String(req.params['id']), req.body), 'Saved.'));
  router.delete(
    '/employees/:userId/documents/:id',
    validate({ params: employeeDocumentParamsSchema }),
    h(async (req) => {
      await uc.remove(viewer(req), uid(req), String(req.params['id']));
      return {};
    }, 'Document removed.'),
  );
}
