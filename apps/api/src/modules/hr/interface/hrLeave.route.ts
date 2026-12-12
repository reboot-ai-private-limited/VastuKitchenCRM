import type { Request, RequestHandler, Router } from 'express';
import type { z } from 'zod';
import { z as zod } from 'zod';
import {
  adjustLeaveBodySchema,
  decideLeaveBodySchema,
  leaveBalancesSheetSchema,
  leaveQuoteSchema,
  leaveRequestBodySchema,
  grantLeaveBodySchema,
  leaveRequestParamsSchema,
  leaveRequestSchema,
  leaveRequestsQuerySchema,
  leaveTypeBodySchema,
  leaveTypeParamsSchema,
  leaveTypeSchema,
  personLeaveParamsSchema,
  personLeaveSchema,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { can, permission, requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { LeaveUseCases, LeaveViewer } from '../application/usecases/leave.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'put' | 'post', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>, description?: string) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Leave'], security, summary, ...(description ? { description } : {}), ...(request ? { request } : {}), responses } as never);

doc('get', '/api/hr/leave/types', 'Leave types (everyone)', undefined, { 200: okResponse('Types, active first', zod.array(leaveTypeSchema)) });
doc('post', '/api/hr/leave/types', 'Add a leave type (HR settings: edit)', { body: json(leaveTypeBodySchema) }, { 200: okResponse('The type', leaveTypeSchema), 409: errorResponse('Code already used') });
doc('put', '/api/hr/leave/types/{id}', 'Change a leave type (HR settings: edit)', { params: leaveTypeParamsSchema, body: json(leaveTypeBodySchema) }, { 200: okResponse('The type', leaveTypeSchema) }, 'The code cannot change. New rules apply to credits not yet made.');
doc('post', '/api/hr/leave/types/presets', 'Add the usual types that are missing: CL, SL, EL, LWP (HR settings: edit)', undefined, { 200: okResponse('All types', zod.array(leaveTypeSchema)) });
doc('get', '/api/hr/employees/{userId}/leave', "A person's balances and leave ledger (own, or Leave: view all)", { params: personLeaveParamsSchema }, { 200: okResponse('Balances and entries', personLeaveSchema) }, 'Credits due up to today and year ends are written on read, once each.');
doc('get', '/api/hr/leave/balances', "Everyone's balances (Leave: view all)", undefined, { 200: okResponse('One row per person', leaveBalancesSheetSchema) });
doc('post', '/api/hr/leave/adjust', 'Add or take days by hand, with a reason (Leave: edit all)', { body: json(adjustLeaveBodySchema) }, { 200: okResponse("The person's leave", personLeaveSchema) }, 'For opening balances when moving to this system, or corrections.');
doc('post', '/api/hr/leave/quote', 'What a leave request would cost, before asking', { body: json(leaveRequestBodySchema) }, { 200: okResponse('Days, balance after, and any problem', leaveQuoteSchema) });
doc('post', '/api/hr/leave/grant', 'Add leave for a person, approved at once; paid by the type or marked unpaid (Leave: edit all)', { body: json(grantLeaveBodySchema) }, { 200: okResponse('The leave', leaveRequestSchema), 400: errorResponse('Not enough balance, overlap, month finalized…') });
doc('post', '/api/hr/leave/grant/quote', 'What leave added for a person would cost (Leave: edit all)', { body: json(grantLeaveBodySchema) }, { 200: okResponse('Days, balance after, and any problem', leaveQuoteSchema) });
doc('post', '/api/hr/leave/requests', 'Ask for leave', { body: json(leaveRequestBodySchema) }, { 200: okResponse('The request', leaveRequestSchema), 400: errorResponse('Not enough balance, probation, overlap…') });
doc('get', '/api/hr/leave/requests', 'My requests, the ones I may decide (`inbox`), or all (`all`, Leave: view all)', { query: leaveRequestsQuerySchema }, { 200: okResponse('Newest first', zod.array(leaveRequestSchema)) });
doc('post', '/api/hr/leave/requests/{id}/decide', 'Approve or reject (team lead of the same role, or Leave: edit all)', { params: leaveRequestParamsSchema, body: json(decideLeaveBodySchema) }, { 200: okResponse('The request', leaveRequestSchema), 409: errorResponse('Already decided, or no longer enough balance') });
doc('post', '/api/hr/leave/requests/{id}/cancel', 'Cancel: my pending or not-yet-started leave; HR any approved leave (the days go back)', { params: leaveRequestParamsSchema }, { 200: okResponse('The request', leaveRequestSchema) });

/** Adds the leave routes to the `/api/hr` router (already authenticated). */
export function addHrLeaveRoutes(router: Router, uc: LeaveUseCases): void {
  const viewer = (req: Request): LeaveViewer => {
    if (!req.user) throw AppError.unauthenticated();
    const u = req.user;
    const all = (level: 'VIEW' | 'EDIT') => can(u.role, 'leave', level) && permission(u.role, 'leave').scope === 'ALL';
    return { id: u.sub, role: u.role, isLead: u.isLead, canViewAll: all('VIEW'), canEditAll: all('EDIT') };
  };
  const h = (fn: (req: Request) => Promise<unknown>, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const settingsEdit = requireSection('hrSettings', 'EDIT');
  const leaveSection = requireSection('leave');
  const viewAll: RequestHandler = (req, _res, next) => next(viewer(req).canViewAll ? undefined : AppError.forbidden());
  const editAll: RequestHandler = (req, _res, next) => next(viewer(req).canEditAll ? undefined : AppError.forbidden());

  router.get('/leave/types', h(() => uc.listTypes()));
  router.post('/leave/types/presets', settingsEdit, h((req) => uc.addPresets(viewer(req).id), 'Added.'));
  router.post('/leave/types', settingsEdit, validate({ body: leaveTypeBodySchema }), h((req) => uc.saveType(viewer(req).id, null, req.body), 'Leave type saved.'));
  router.put('/leave/types/:id', settingsEdit, validate({ params: leaveTypeParamsSchema, body: leaveTypeBodySchema }), h((req) => uc.saveType(viewer(req).id, String(req.params['id']), req.body), 'Leave type saved.'));

  router.get('/employees/:userId/leave', leaveSection, validate({ params: personLeaveParamsSchema }), h((req) => uc.personLeave(viewer(req), String(req.params['userId']))));
  router.get('/leave/balances', viewAll, h(() => uc.sheet()));
  router.post('/leave/adjust', editAll, validate({ body: adjustLeaveBodySchema }), h((req) => uc.adjust(viewer(req).id, req.body), 'Balance changed.'));

  router.post(
    '/leave/quote',
    leaveSection,
    validate({ body: leaveRequestBodySchema }),
    h(async (req) => {
      const q = await uc.quote(viewer(req).id, req.body);
      return { days: q.days, dates: q.dates, balance: q.balance, availableAfter: q.availableAfter, problem: q.problem };
    }),
  );
  router.post('/leave/requests', leaveSection, validate({ body: leaveRequestBodySchema }), h((req) => uc.request(viewer(req), req.body), 'Sent for approval.'));
  router.post(
    '/leave/grant/quote',
    editAll,
    validate({ body: grantLeaveBodySchema }),
    h(async (req) => {
      const q = await uc.quote(req.body.userId, req.body);
      const problem = req.body.unpaid && q.problem?.startsWith('Not enough') ? null : q.problem;
      return { days: q.days, dates: q.dates, balance: q.balance, availableAfter: q.availableAfter, problem };
    }),
  );
  router.post('/leave/grant', editAll, validate({ body: grantLeaveBodySchema }), h((req) => uc.grant(viewer(req), req.body), 'Leave added.'));
  router.get(
    '/leave/requests',
    leaveSection,
    validate({ query: leaveRequestsQuerySchema }),
    h((req) => {
      const q = req.query as unknown as zod.infer<typeof leaveRequestsQuerySchema>;
      return uc.list(viewer(req), q.view, q.status);
    }),
  );
  router.post(
    '/leave/requests/:id/decide',
    leaveSection,
    validate({ params: leaveRequestParamsSchema, body: decideLeaveBodySchema }),
    h((req) => uc.decide(viewer(req), String(req.params['id']), req.body.decision, req.body.note), 'Decided.'),
  );
  router.post('/leave/requests/:id/cancel', leaveSection, validate({ params: leaveRequestParamsSchema }), h((req) => uc.cancel(viewer(req), String(req.params['id'])), 'Cancelled.'));
}
