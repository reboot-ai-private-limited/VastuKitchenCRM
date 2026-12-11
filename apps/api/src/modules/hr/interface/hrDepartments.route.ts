import type { Request, RequestHandler, Router } from 'express';
import { z } from 'zod';
import { departmentParamsSchema, departmentSchema, saveDepartmentBodySchema } from '@vastu/contracts';
import { requireSection } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { DepartmentUseCases } from '../application/usecases/departments.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'post' | 'put' | 'delete', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Departments'], security, summary, ...(request ? { request } : {}), responses } as never);

doc('get', '/api/hr/departments', 'Departments with how many people are in each (any signed-in staff)', undefined, { 200: okResponse('Departments', z.array(departmentSchema)) });
doc('post', '/api/hr/departments', 'Add a department (HR settings: edit)', { body: json(saveDepartmentBodySchema) }, { 200: okResponse('The department', departmentSchema), 409: errorResponse('Name already used') });
doc('put', '/api/hr/departments/{id}', 'Change a department (HR settings: edit)', { params: departmentParamsSchema, body: json(saveDepartmentBodySchema) }, { 200: okResponse('The department', departmentSchema), 404: errorResponse('No such department'), 409: errorResponse('Name used, or people still in it') });
doc('delete', '/api/hr/departments/{id}', 'Delete a department with nobody in it (Super admin only)', { params: departmentParamsSchema }, { 200: okResponse('Deleted', z.null()), 403: errorResponse('Not a Super admin'), 404: errorResponse('No such department'), 409: errorResponse('People are still in it') });

export function addHrDepartmentRoutes(router: Router, departments: DepartmentUseCases): void {
  const h = (fn: (req: Request) => Promise<unknown> | unknown, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const actorId = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    return req.user.sub;
  };
  const settingsEdit = requireSection('hrSettings', 'EDIT');
  const superAdminOnly: RequestHandler = (req, _res, next) => {
    if (!req.user) return next(AppError.unauthenticated());
    if (req.user.role !== 'ADMIN' || !req.user.isLead) return next(AppError.forbidden('Only a Super admin can delete this.'));
    next();
  };
  router.get('/departments', h(() => departments.list()));
  router.post('/departments', settingsEdit, validate({ body: saveDepartmentBodySchema }), h((req) => departments.create(actorId(req), req.body), 'Department added.'));
  router.put('/departments/:id', settingsEdit, validate({ params: departmentParamsSchema, body: saveDepartmentBodySchema }), h((req) => departments.update(actorId(req), String(req.params['id']), req.body), 'Saved.'));
  router.delete('/departments/:id', settingsEdit, superAdminOnly, validate({ params: departmentParamsSchema }), h(async (req) => { await departments.remove(actorId(req), String(req.params['id'])); return null; }, 'Deleted.'));
}
