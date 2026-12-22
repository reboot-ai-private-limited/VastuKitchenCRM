import { staffSection } from '@/shared/access/permissions.js';
import { Router } from 'express';
import type { Request } from 'express';
import {
  boqCatalogQuerySchema,
  boqProjectParamsSchema,
  boqSchema,
  catalogVariantSchema,
  saveBoqBodySchema,
} from '@vastu/contracts';
import { z } from 'zod';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import { boqPdf } from './boq.pdf.js';
import type { BoqService } from '../application/usecases/boq.usecases.js';

const actorOf = (req: Request) => {
  if (!req.user) throw AppError.unauthenticated();
  return { id: req.user.sub, role: req.user.role, isLead: req.user.isLead };
};
const pid = (req: Request) => String(req.params['projectId']);

const TAG = ['BOQ'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'put' | 'post', path: string, summary: string, request: Record<string, unknown>, responses: Record<string | number, unknown>, description?: string) =>
  openApiRegistry.registerPath({ method, path, tags: TAG, security, summary, ...(description ? { description } : {}), request, responses } as never);

doc('get', '/api/projects/{projectId}/boq', 'The project’s BOQ with live stock for every line', { params: boqProjectParamsSchema }, { 200: okResponse('BOQ', boqSchema), 404: errorResponse('Not on this project') }, 'Lines are catalog products. Each shows Available / Partial / None from free stock. It is read-only once the BOQ to-do is done.');
doc('get', '/api/projects/{projectId}/boq/pdf', 'The BOQ as a printable list for Back office', { params: boqProjectParamsSchema }, { 200: { description: 'PDF' }, 404: errorResponse('Not on this project') }, 'Quantities and stock only, no prices.');
doc('put', '/api/projects/{projectId}/boq', 'Replace the BOQ lines', { params: boqProjectParamsSchema, body: json(saveBoqBodySchema) }, { 200: okResponse('Saved', boqSchema), 409: errorResponse('Marked done, or no BOQ step in this project’s list') });
doc('get', '/api/projects/{projectId}/boq/products', 'Search the catalog to add to the BOQ', { params: boqProjectParamsSchema, query: boqCatalogQuerySchema }, { 200: okResponse('Products', z.array(catalogVariantSchema)) });
doc('post', '/api/projects/{projectId}/boq/orders', 'Make the sales quotation and one purchase quotation per vendor', { params: boqProjectParamsSchema }, { 200: okResponse('Orders made', boqSchema), 409: errorResponse('Already made, no lines, or a short product has no vendor') }, 'Nothing is confirmed. Admin, Office and Estimation only.');

export function buildBoqRouter(svc: BoqService, company: () => Promise<string> = async () => 'Vaastu Kitchen'): Router {
  const router = Router();
  const params = { params: boqProjectParamsSchema };
  const h = asyncHandler;

  router.get('/projects/:projectId/boq', authenticate, staffSection('projects'), validate(params), h(async (req, res) => {
    sendSuccess(req, res, await svc.get(actorOf(req), pid(req)), 'BOQ ready.');
  }));
  router.get('/projects/:projectId/boq/pdf', authenticate, staffSection('projects'), validate(params), h(async (req, res) => {
    const actor = actorOf(req);
    const boq = await svc.get(actor, pid(req));
    const file = await boqPdf(boq, await svc.projectName(actor, pid(req)), await company());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="BOQ.pdf"');
    res.send(file);
  }));
  router.put('/projects/:projectId/boq', authenticate, staffSection('projects'), validate({ ...params, body: saveBoqBodySchema }), h(async (req, res) => {
    sendSuccess(req, res, await svc.save(actorOf(req), pid(req), req.body), 'BOQ saved.');
  }));
  router.get('/projects/:projectId/boq/products', authenticate, staffSection('projects'), validate({ ...params, query: boqCatalogQuerySchema }), h(async (req, res) => {
    const q = req.query as unknown as { search?: string; limit: number };
    sendSuccess(req, res, await svc.search(actorOf(req), pid(req), q.search, q.limit), 'Products ready.');
  }));
  router.post('/projects/:projectId/boq/orders', authenticate, staffSection('projects'), validate(params), h(async (req, res) => {
    sendSuccess(req, res, await svc.createOrders(actorOf(req), pid(req)), 'Orders made.');
  }));
  return router;
}
