import type { Request, RequestHandler, Router } from 'express';
import { z } from 'zod';
import {
  createLetterBodySchema,
  generatedLetterSchema,
  letterParamsSchema,
  letterTemplateParamsSchema,
  letterTemplateSchema,
  saveLetterTemplateBodySchema,
} from '@vastu/contracts';
import { requireSection } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { LetterUseCases } from '../application/usecases/letters.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'post' | 'put' | 'delete', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Letters'], security, summary, ...(request ? { request } : {}), responses } as never);

doc('get', '/api/hr/letter-templates', 'Letter templates (Employees: view)', undefined, { 200: okResponse('Templates', z.array(letterTemplateSchema)) });
doc('post', '/api/hr/letter-templates', 'Add a letter template (HR settings: edit)', { body: json(saveLetterTemplateBodySchema) }, { 200: okResponse('The template', letterTemplateSchema), 409: errorResponse('Name already used') });
doc('put', '/api/hr/letter-templates/{id}', 'Change a letter template (HR settings: edit)', { params: letterTemplateParamsSchema, body: json(saveLetterTemplateBodySchema) }, { 200: okResponse('The template', letterTemplateSchema), 404: errorResponse('No such template') });
doc('get', '/api/hr/letters', 'Generated letters, newest first; ?userId= for one person (Employees: view)', undefined, { 200: okResponse('Letters', z.array(generatedLetterSchema)) });
doc('post', '/api/hr/letters', 'Save a letter as a draft, or issue it at once (Employees: edit)', { body: json(createLetterBodySchema) }, { 200: okResponse('The letter', generatedLetterSchema) });
doc('post', '/api/hr/letters/{id}/issue', 'Issue a draft; it is then read-only (Employees: edit)', { params: letterParamsSchema }, { 200: okResponse('The letter', generatedLetterSchema), 409: errorResponse('Already issued') });
doc('delete', '/api/hr/letters/{id}', 'Delete a draft (Employees: edit)', { params: letterParamsSchema }, { 200: okResponse('Deleted', z.object({})), 409: errorResponse('Issued letters stay') });

export function addHrLetterRoutes(router: Router, letters: LetterUseCases): void {
  const h = (fn: (req: Request) => Promise<unknown> | unknown, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const actorId = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    return req.user.sub;
  };
  const view = requireSection('employees', 'VIEW');
  const edit = requireSection('employees', 'EDIT');
  const settingsEdit = requireSection('hrSettings', 'EDIT');
  const id = (req: Request) => String(req.params['id']);

  router.get('/letter-templates', view, h(() => letters.listTemplates()));
  router.post('/letter-templates', settingsEdit, validate({ body: saveLetterTemplateBodySchema }), h((req) => letters.createTemplate(actorId(req), req.body), 'Template added.'));
  router.put('/letter-templates/:id', settingsEdit, validate({ params: letterTemplateParamsSchema, body: saveLetterTemplateBodySchema }), h((req) => letters.updateTemplate(actorId(req), id(req), req.body), 'Saved.'));
  router.get('/letters', view, h((req) => letters.list(typeof req.query['userId'] === 'string' ? req.query['userId'] : undefined)));
  router.post('/letters', edit, validate({ body: createLetterBodySchema }), h((req) => letters.create(actorId(req), req.body), 'Letter saved.'));
  router.post('/letters/:id/issue', edit, validate({ params: letterParamsSchema }), h((req) => letters.issue(actorId(req), id(req)), 'Letter issued.'));
  router.delete('/letters/:id', edit, validate({ params: letterParamsSchema }), h(async (req) => {
    await letters.remove(actorId(req), id(req));
    return {};
  }, 'Draft deleted.'));
}
