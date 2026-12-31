import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  STAFF_ROLES,
  leadCoordinatesSchema,
  addLeadMemberBodySchema,
  assignLeadBodySchema,
  bulkAssignLeadsBodySchema,
  bulkAssignLeadsResultSchema,
  leadMemberParamsSchema,
  leadWorkParamsSchema,
  teamCandidatesQuerySchema,
  leadTeamCandidateSchema,
  callSchema,
  callStatSchema,
  callStatsQuerySchema,
  changeLeadStatusBodySchema,
  completeLeadDesignBodySchema,
  createLeadBodySchema,
  importLeadsBodySchema,
  importResultSchema,
  leadActivitySchema,
  leadDesignSchema,
  leadIdParamsSchema,
  leadPageSchema,
  measurementLeadSchema,
  measurementLeadPageSchema,
  leadSchema,
  listLeadsQuerySchema,
  recordCallBodySchema,
  recordVisitBodySchema,
  setEstimatorsBodySchema,
  updateLeadBodySchema,
  uploadTicketSchema,
  visitSchema,
} from '@vastu/contracts';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { requireSection } from '@/shared/access/permissions.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

const TAG = ['Leads'];
const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const params = { params: leadIdParamsSchema };
const notFound = errorResponse('Not found (also returned for a lead outside your scope)');

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/leads',
  tags: TAG,
  security,
  summary: 'List leads (Admin, Office: all; Sales: only their own)',
  description:
    'Filters: `status`, `source`, `assignedTo` (`me`, `unassigned` or a user id), `stuck=true`, `search` (name, phone, city).',
  request: { query: listLeadsQuerySchema },
  responses: { 200: okResponse('A page of leads', z.union([leadPageSchema, measurementLeadPageSchema])) },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads',
  tags: TAG,
  security,
  summary: 'Add a lead (Admin, Sales, Office). A Sales user owns what they add',
  request: { body: json(createLeadBodySchema) },
  responses: {
    201: okResponse('Created', leadSchema),
    409: errorResponse('Phone already exists; `data.existingLeadId` says which lead'),
  },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/import',
  tags: TAG,
  security,
  summary: 'Bulk add from CSV rows parsed by the web app (Admin, Office), max 500',
  description:
    'Each row is validated on its own. Existing phones and repeats in the file are reported as duplicates, never overwritten. Imported leads are unassigned.',
  request: { body: json(importLeadsBodySchema) },
  responses: { 201: okResponse('Result per row', importResultSchema) },
});
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/leads/call-stats',
  tags: TAG,
  security,
  summary: 'Calls, answered calls and talk time per employee (Admin). Defaults to today',
  request: { query: callStatsQuerySchema },
  responses: { 200: okResponse('Per-employee numbers', z.array(callStatSchema)) },
});
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/leads/{id}',
  tags: TAG,
  security,
  summary: 'One lead',
  request: params,
  responses: { 200: okResponse('The lead', z.union([leadSchema, measurementLeadSchema])), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'patch',
  path: '/api/leads/{id}/coordinates',
  tags: TAG,
  security,
  summary: 'Save site coordinates for an accessible lead (Measurement and Design)',
  request: { ...params, body: json(leadCoordinatesSchema) },
  responses: { 200: okResponse('Location updated', z.object({})), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'patch',
  path: '/api/leads/{id}',
  tags: TAG,
  security,
  summary: 'Edit contact details (Admin, Sales). `null` clears an optional field',
  request: { ...params, body: json(updateLeadBodySchema) },
  responses: {
    200: okResponse('Updated', leadSchema),
    404: notFound,
    409: errorResponse('Phone already used by another lead'),
  },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/bulk-assign',
  tags: TAG,
  security,
  summary: 'Assign several leads to one sales person (Admin, Sales leader); leads you may not hand out are skipped',
  request: { body: json(bulkAssignLeadsBodySchema) },
  responses: {
    200: okResponse('Assigned', bulkAssignLeadsResultSchema),
    400: errorResponse('Not a sales user'),
  },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/{id}/assign',
  tags: TAG,
  security,
  summary:
    'Assign to a sales person. Admin: any lead, or `userId: null` to unassign. Sales leader: an unassigned lead or one on their team. Other sales people cannot assign',
  request: { ...params, body: json(assignLeadBodySchema) },
  responses: {
    200: okResponse('Assigned', leadSchema),
    400: errorResponse('Not a sales user'),
    404: notFound,
  },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/{id}/status',
  tags: TAG,
  security,
  summary:
    'Move to any status (Admin, Sales). `LOST` needs `lostReason`; `WON` creates the customer',
  request: { ...params, body: json(changeLeadStatusBodySchema) },
  responses: {
    200: okResponse('Updated', leadSchema),
    400: errorResponse('Same status, or reason missing'),
    404: notFound,
  },
});
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/leads/{id}/timeline',
  tags: TAG,
  security,
  summary: 'Activity timeline, newest first',
  request: params,
  responses: { 200: okResponse('Activities', z.array(leadActivitySchema)), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/{id}/calls',
  tags: TAG,
  security,
  summary: "Record a call from the phone's call log (Admin, Sales). Safe to retry",
  description:
    'Idempotent on (lead, user, startedAt): a retry returns the stored call with 200. The first call on a NEW lead moves it to CONTACTED. The app must only upload calls to numbers of leads assigned to the user.',
  request: { ...params, body: json(recordCallBodySchema) },
  responses: {
    201: okResponse('Recorded', callSchema),
    200: okResponse('Already recorded', callSchema),
    404: notFound,
  },
});
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/leads/{id}/calls',
  tags: TAG,
  security,
  summary: 'Call history (Admin, Sales)',
  request: params,
  responses: { 200: okResponse('Calls, newest first', z.array(callSchema)), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/{id}/visits/media-upload/sign',
  tags: TAG,
  security,
  summary: 'Signed upload ticket for visit photos and videos (Admin, Sales)',
  request: params,
  responses: { 200: okResponse('Signed upload ticket', uploadTicketSchema), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/{id}/visits',
  tags: TAG,
  security,
  summary: 'Check in a visit with GPS (Admin, Sales). Allowed on any lead, including Won',
  request: { ...params, body: json(recordVisitBodySchema) },
  responses: { 201: okResponse('Recorded', visitSchema), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/leads/{id}/visits',
  tags: TAG,
  security,
  summary: 'Visit history (anyone who can open the lead)',
  request: params,
  responses: { 200: okResponse('Visits, newest first', z.array(visitSchema)), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/{id}/team',
  tags: TAG,
  security,
  summary: 'Put someone on the lead (owner, Admin, Sales lead, or their department lead)',
  request: { ...params, body: json(addLeadMemberBodySchema) },
  responses: {
    200: okResponse('The lead', leadSchema),
    403: errorResponse('Not allowed'),
    404: notFound,
  },
});
openApiRegistry.registerPath({
  method: 'delete',
  path: '/api/leads/{id}/team/{userId}',
  tags: TAG,
  security,
  summary: 'Take someone off the lead',
  request: { params: leadMemberParamsSchema },
  responses: { 200: okResponse('The lead', leadSchema), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/leads/{id}/team/candidates',
  tags: TAG,
  security,
  summary: 'Active people who can do a part (OTHER: anyone on staff)',
  request: { ...params, query: teamCandidatesQuerySchema },
  responses: { 200: okResponse('People', z.array(leadTeamCandidateSchema)), 404: notFound },
});
const measurementDeletion = z.object({ id: z.string().min(1), deleted: z.boolean() });
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/{id}/measurements/deletion',
  tags: TAG,
  security,
  summary: 'Soft delete a measurement or restore it as an admin',
  request: { ...params, body: json(measurementDeletion) },
  responses: { 200: okResponse('Updated', z.object({})), 403: errorResponse('Not allowed'), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/{id}/work/{kind}/deletion',
  tags: TAG,
  security,
  summary: 'Soft delete a measurement, design or estimate entry, or restore it as an admin',
  request: { params: leadWorkParamsSchema, body: json(measurementDeletion) },
  responses: { 200: okResponse('Updated', z.object({})), 403: errorResponse('Not allowed'), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'get',
  path: '/api/leads/{id}/work/{kind}',
  tags: TAG,
  security,
  summary: 'Measurement / design / estimate entries, newest first',
  request: { params: leadWorkParamsSchema, query: z.object({ deleted: z.enum(['true', 'false']).optional() }) },
  responses: { 200: okResponse('Entries', z.array(leadDesignSchema)), 404: notFound },
});
openApiRegistry.registerPath({
  method: 'post',
  path: '/api/leads/{id}/work/{kind}',
  tags: TAG,
  security,
  summary: 'Add an entry (that department or Admin); final = its lead or Admin, moves the status',
  request: { params: leadWorkParamsSchema, body: json(completeLeadDesignBodySchema) },
  responses: {
    201: okResponse('Entry', leadDesignSchema),
    403: errorResponse('Not allowed'),
    404: notFound,
  },
});

export interface LeadsControllers {
  list: RequestHandler;
  create: RequestHandler;
  importLeads: RequestHandler;
  callStats: RequestHandler;
  get: RequestHandler;
  updateCoordinates: RequestHandler;
  update: RequestHandler;
  assign: RequestHandler;
  changeStatus: RequestHandler;
  timeline: RequestHandler;
  recordCall: RequestHandler;
  listCalls: RequestHandler;
  signVisitMedia: RequestHandler;
  recordVisit: RequestHandler;
  listVisits: RequestHandler;
  signDesignMedia: RequestHandler;
  completeDesign: RequestHandler;
  setMeasurementDeleted: RequestHandler;
  listDesigns: RequestHandler;
  setEstimators: RequestHandler;
  estimatorCandidates: RequestHandler;
  poolAssign: RequestHandler;
  assignOptions: RequestHandler;
  addMember: RequestHandler;
  removeMember: RequestHandler;
  teamCandidates: RequestHandler;
}

export function buildLeadsRouter(c: LeadsControllers): Router {
  const router = Router();
  // The Leads row of the matrix: View opens them, changing one needs Edit.
  router.use(authenticate, requireSection('leads'));
  const change = requireSection('leads', 'EDIT');
  const staff = requireRole(...STAFF_ROLES);

  // Fixed paths first, so `/import` and `/call-stats` are never read as an `:id`.
  router.get('/', staff, validate({ query: listLeadsQuerySchema }), c.list);
  router.post(
    '/',
    change,
    requireRole('ADMIN', 'SALES', 'OFFICE'),
    validate({ body: createLeadBodySchema }),
    c.create,
  );
  router.post(
    '/import',
    change,
    requireRole('ADMIN', 'OFFICE'),
    validate({ body: importLeadsBodySchema }),
    c.importLeads,
  );
  router.get('/assign-options', requireRole('ADMIN', 'SALES'), c.assignOptions);
  router.post(
    '/bulk-assign',
    change,
    requireRole('ADMIN', 'SALES'),
    validate({ body: bulkAssignLeadsBodySchema }),
    c.poolAssign,
  );
  router.get(
    '/estimator-candidates',
    requireRole('ADMIN', 'SALES', 'ESTIMATION'),
    c.estimatorCandidates,
  );
  router.get(
    '/call-stats',
    requireRole('ADMIN'),
    validate({ query: callStatsQuerySchema }),
    c.callStats,
  );

  const id = validate({ params: leadIdParamsSchema });
  // Anyone on staff reaches a lead's page; LeadAccess shows only the leads they are on.
  router.get('/:id', staff, id, c.get);
  // Measurement / design / estimate entries (the design routes below are the DESIGN kind).
  // Any staff member who can view this lead can record its measurements.
  const writeWork: RequestHandler = (req, res, next) =>
    req.params['kind'] === 'MEASUREMENT' && req.body?.final !== true ? next() : change(req, res, next);
  const work = validate({ params: leadWorkParamsSchema });
  router.post('/:id/measurements/deletion', staff,
    validate({ params: leadIdParamsSchema, body: measurementDeletion }), c.setMeasurementDeleted);
  router.post('/:id/work/:kind/deletion', staff,
    validate({ params: leadWorkParamsSchema, body: measurementDeletion }), c.setMeasurementDeleted);
  router.get('/:id/work/:kind', staff, work, c.listDesigns);
  router.post('/:id/work/:kind/media-upload/sign',
    writeWork, staff, work, c.signDesignMedia);
  router.post(
    '/:id/work/:kind',
    writeWork,
    staff,
    validate({ params: leadWorkParamsSchema, body: completeLeadDesignBodySchema }),
    c.completeDesign,
  );
  router.patch('/:id/coordinates', change, requireRole('MEASUREMENT', 'DESIGNER'),
    validate({ params: leadIdParamsSchema, body: leadCoordinatesSchema }), c.updateCoordinates);
  // Field teams only get contacts, coordinates and their own work kind.
  router.use(requireRole(...STAFF_ROLES.filter((role) => role !== 'MEASUREMENT' && role !== 'DESIGNER')));
  router.get('/:id/timeline', staff, id, c.timeline);
  router.patch(
    '/:id',
    change,
    requireRole('ADMIN', 'SALES'),
    validate({ params: leadIdParamsSchema, body: updateLeadBodySchema }),
    c.update,
  );
  router.post(
    '/:id/assign',
    change,
    requireRole('ADMIN', 'SALES'),
    validate({ params: leadIdParamsSchema, body: assignLeadBodySchema }),
    c.assign,
  );
  router.post(
    '/:id/status',
    change,
    requireRole('ADMIN', 'SALES', 'DESIGNER', 'ESTIMATION'),
    validate({ params: leadIdParamsSchema, body: changeLeadStatusBodySchema }),
    c.changeStatus,
  );
  router.post(
    '/:id/calls',
    change,
    requireRole('ADMIN', 'SALES'),
    validate({ params: leadIdParamsSchema, body: recordCallBodySchema }),
    c.recordCall,
  );
  router.get('/:id/calls', requireRole('ADMIN', 'SALES'), id, c.listCalls);
  // Log visits: the "Visits" permission, on a lead they can open.
  const visitor = requireSection('visits', 'EDIT');
  router.post('/:id/visits/media-upload/sign', visitor, id, c.signVisitMedia);
  router.post(
    '/:id/visits',
    visitor,
    validate({ params: leadIdParamsSchema, body: recordVisitBodySchema }),
    c.recordVisit,
  );
  router.get('/:id/visits', staff, id, c.listVisits);
  // The lead's team. Who may add whom (owner, Admin, a department lead) is checked in the use case.
  router.get(
    '/:id/team/candidates',
    staff,
    validate({ params: leadIdParamsSchema, query: teamCandidatesQuerySchema }),
    c.teamCandidates,
  );
  router.post(
    '/:id/team',
    staff,
    validate({ params: leadIdParamsSchema, body: addLeadMemberBodySchema }),
    c.addMember,
  );
  router.delete(
    '/:id/team/:userId',
    staff,
    validate({ params: leadMemberParamsSchema }),
    c.removeMember,
  );
  // Who exactly may (Admin, Sales leader, Estimation head) is checked in the use case.
  router.put(
    '/:id/estimators',
    change,
    requireRole('ADMIN', 'SALES', 'ESTIMATION'),
    validate({ params: leadIdParamsSchema, body: setEstimatorsBodySchema }),
    c.setEstimators,
  );
  router.post(
    '/:id/design/media-upload/sign',
    change,
    requireRole('ADMIN', 'DESIGNER'),
    id,
    c.signDesignMedia,
  );
  router.post(
    '/:id/design/complete',
    change,
    requireRole('ADMIN', 'DESIGNER'),
    validate({ params: leadIdParamsSchema, body: completeLeadDesignBodySchema }),
    c.completeDesign,
  );
  router.get('/:id/design', staff, id, c.listDesigns);
  return router;
}
