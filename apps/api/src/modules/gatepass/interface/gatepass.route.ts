import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  cancelGatePassBodySchema,
  createGatePassBodySchema,
  gatePassParamsSchema,
  gatePassProjectParamsSchema,
  gatePassReadySchema,
  gatePassSchema,
  goneOutBodySchema,
  listGatePassesQuerySchema,
  notSendingBodySchema,
  projectGatePassSchema,
  type GatePassStatus,
} from '@vastu/contracts';
import { requireSection } from '@/shared/access/permissions.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { GateActor, GatePassService } from '../application/gatepass.usecases.js';
import { gatePassPdf } from './gatepass.pdf.js';

const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (
  method: 'get' | 'post' | 'put',
  path: string,
  summary: string,
  request: Record<string, unknown> | undefined,
  ok: z.ZodTypeAny,
) =>
  openApiRegistry.registerPath({
    method,
    path,
    tags: ['Gate pass'],
    security: [{ bearerAuth: [] }],
    summary,
    ...(request ? { request } : {}),
    responses: {
      200: okResponse('OK', ok),
      403: errorResponse('No access to gate passes'),
      409: errorResponse('Not allowed in its current state'),
    },
  } as never);

const pass = { params: gatePassParamsSchema };
const project = { params: gatePassProjectParamsSchema };
doc(
  'get',
  '/api/gate-passes',
  'Gate passes, newest first',
  { query: listGatePassesQuerySchema },
  z.array(gatePassSchema),
);
doc(
  'get',
  '/api/gate-passes/ready',
  'Projects whose Dispatch step is open',
  undefined,
  z.array(gatePassReadySchema),
);
doc(
  'get',
  '/api/projects/{projectId}/gate-pass',
  'What is left to send, and the project’s passes',
  project,
  projectGatePassSchema,
);
doc(
  'post',
  '/api/projects/{projectId}/gate-passes',
  'Make a gate pass',
  { ...project, body: json(createGatePassBodySchema) },
  gatePassSchema,
);
doc(
  'put',
  '/api/projects/{projectId}/gate-pass/not-sending',
  'Mark a BOQ product as used in the factory',
  { ...project, body: json(notSendingBodySchema) },
  projectGatePassSchema,
);
doc(
  'post',
  '/api/gate-passes/{passId}/gone-out',
  'The goods have left',
  { ...pass, body: json(goneOutBodySchema) },
  gatePassSchema,
);
doc(
  'post',
  '/api/gate-passes/{passId}/cancel',
  'Cancel a pass that has not gone out',
  { ...pass, body: json(cancelGatePassBodySchema) },
  gatePassSchema,
);
doc('get', '/api/gate-passes/{passId}/pdf', 'The printable slip', pass, z.any());

const actorOf = (req: Request): GateActor => ({
  id: req.user!.sub,
  role: req.user!.role,
  isLead: req.user!.isLead,
});

export interface GatePassRouteDeps {
  service: GatePassService;
  company: () => Promise<string>;
  timeZone: string;
}

/** Mounted at `/api`: the paths are complete. Guards are per route so nothing else is caught. */
export function buildGatePassRouter({ service, company, timeZone }: GatePassRouteDeps): Router {
  const router = Router();
  const view: RequestHandler[] = [authenticate, requireSection('gatePass')];
  const edit: RequestHandler[] = [authenticate, requireSection('gatePass', 'EDIT')];
  const handle = (fn: (req: Request) => Promise<unknown>, message = 'OK'): RequestHandler =>
    asyncHandler(async (req, res) => {
      sendSuccess(req, res, await fn(req), message);
    });
  const passId = (req: Request) => req.params['passId'] as string;
  const projectId = (req: Request) => req.params['projectId'] as string;

  router.get(
    '/gate-passes',
    ...view,
    validate({ query: listGatePassesQuerySchema }),
    handle((req) => service.list(actorOf(req), (req.query as { status?: GatePassStatus }).status)),
  );
  router.get(
    '/gate-passes/ready',
    ...view,
    handle((req) => service.ready(actorOf(req))),
  );
  router.get(
    '/projects/:projectId/gate-pass',
    ...view,
    validate({ params: gatePassProjectParamsSchema }),
    handle((req) => service.forProject(actorOf(req), projectId(req))),
  );
  router.post(
    '/projects/:projectId/gate-passes',
    ...edit,
    validate({ params: gatePassProjectParamsSchema, body: createGatePassBodySchema }),
    handle((req) => service.create(actorOf(req), projectId(req), req.body), 'Gate pass made.'),
  );
  router.put(
    '/projects/:projectId/gate-pass/not-sending',
    ...edit,
    validate({ params: gatePassProjectParamsSchema, body: notSendingBodySchema }),
    handle(
      (req) =>
        service.setNotSending(
          actorOf(req),
          projectId(req),
          req.body.variantId,
          req.body.notSending,
        ),
      'Saved.',
    ),
  );
  router.post(
    '/gate-passes/:passId/gone-out',
    ...edit,
    validate({ params: gatePassParamsSchema, body: goneOutBodySchema }),
    handle(
      (req) => service.goneOut(actorOf(req), passId(req), req.body.everything),
      'Marked gone out.',
    ),
  );
  router.post(
    '/gate-passes/:passId/cancel',
    ...edit,
    validate({ params: gatePassParamsSchema, body: cancelGatePassBodySchema }),
    handle(
      (req) => service.cancel(actorOf(req), passId(req), req.body.reason),
      'Gate pass cancelled.',
    ),
  );
  router.get(
    '/gate-passes/:passId/pdf',
    ...view,
    validate({ params: gatePassParamsSchema }),
    asyncHandler(async (req, res) => {
      const found = await service.get(actorOf(req), passId(req));
      const file = await gatePassPdf(found, await company(), timeZone);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${found.number}.pdf"`);
      res.send(file);
    }),
  );
  return router;
}
