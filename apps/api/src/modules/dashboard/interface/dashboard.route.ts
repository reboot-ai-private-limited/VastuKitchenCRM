import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { dashboardQuerySchema, dashboardSchema, personTargetsQuerySchema, personTargetsSchema } from '@vastu/contracts';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireSection } from '@/shared/access/permissions.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/dashboard',
  tags: ['Dashboard'],
  security: [{ bearerAuth: [] }],
  summary:
    'The owner’s dashboard: counters, staff activity, what needs attention, recent customer activity',
  description:
    'Read-only, worked out live from the other modules (nothing is stored). `from`/`to` are inclusive business dates, default today, at most 31 days; they set the period for "new leads", "won value" and each person\'s activity. "Staff present" is always today. **Admin** gets every block. **HR** gets only `staff` and each person\'s attendance (the other blocks are `null`). A block that fails to load is `null` and named in `errors`; the rest still renders. `attention` uses the same Admin-editable day thresholds as the reminders.',
  request: { query: dashboardQuerySchema },
  responses: {
    200: okResponse('The dashboard', dashboardSchema),
    400: errorResponse('"from" after "to", or more than 31 days'),
    403: errorResponse('Admin and HR only'),
  },
});

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/dashboard/people/{userId}/targets',
  tags: ['Dashboard'],
  security: [{ bearerAuth: [] }],
  summary: 'One person\'s sales target against the value they won, for each of the last months (newest first)',
  request: { params: z.object({ userId: z.string().regex(/^[a-f0-9]{24}$/) }), query: personTargetsQuerySchema },
  responses: { 200: okResponse('Target and achievement by month', personTargetsSchema), 403: errorResponse('Admin and HR only') },
});

export function buildDashboardRouter(get: RequestHandler, personTargets: RequestHandler): Router {
  const router = Router();
  router.use(authenticate, requireSection('dashboard'));
  router.get('/', validate({ query: dashboardQuerySchema }), get);
  router.get('/people/:userId/targets', validate({ params: z.object({ userId: z.string().regex(/^[a-f0-9]{24}$/) }), query: personTargetsQuerySchema }), personTargets);
  return router;
}
