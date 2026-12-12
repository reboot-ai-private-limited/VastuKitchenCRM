import type { Request, RequestHandler, Router } from 'express';
import type { z } from 'zod';
import { z as zod } from 'zod';
import {
  dayLedgerParamsSchema,
  dayLedgerQuerySchema,
  dayLedgerSchema,
  decideRegularizationBodySchema,
  holidayParamsSchema,
  holidaySchema,
  holidaysQuerySchema,
  ledgerMonthSchema,
  overtimeMonthSchema,
  dayAdjustBodySchema,
  dayAdjustParamsSchema,
  dayAdjustmentSchema,
  overtimeSheetSchema,
  regularizationParamsSchema,
  regularizationSchema,
  regularizationsQuerySchema,
  requestRegularizationBodySchema,
  holidaysBulkResultSchema,
  saveHolidayBodySchema,
  saveHolidaysBulkBodySchema,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { can, permission, requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type {
  DayAdjustUseCases,
  DayLedgerUseCases,
  HolidayUseCases,
  RegularizationUseCases,
} from '../application/usecases/dayLedger.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (
  method: 'get' | 'put' | 'post' | 'delete',
  path: string,
  summary: string,
  request: Record<string, unknown> | undefined,
  responses: Record<string | number, unknown>,
  description?: string,
) =>
  openApiRegistry.registerPath({
    method,
    path,
    tags: ['HR / Attendance rules'],
    security,
    summary,
    ...(description ? { description } : {}),
    ...(request ? { request } : {}),
    responses,
  } as never);

doc('get', '/api/hr/holidays', 'Holidays of a year (everyone)', { query: holidaysQuerySchema }, { 200: okResponse('Holidays by date', zod.array(holidaySchema)) });
doc('post', '/api/hr/holidays', 'Add a holiday (HR settings: edit)', { body: json(saveHolidayBodySchema) }, {
  200: okResponse('The holiday', holidaySchema),
  409: errorResponse('Already there'),
});
doc('post', '/api/hr/holidays/bulk', 'Add several holidays at once (HR settings: edit)', { body: json(saveHolidaysBulkBodySchema) }, {
  200: okResponse('What happened to each row: created, duplicate, locked month or failed', holidaysBulkResultSchema),
}, 'Up to 100 rows. A row that is already there or sits in a finalized payroll month is reported and skipped; the others are still saved.');
doc('put', '/api/hr/holidays/{id}', 'Change a holiday (HR settings: edit)', { params: holidayParamsSchema, body: json(saveHolidayBodySchema) }, {
  200: okResponse('The holiday', holidaySchema),
});
doc('delete', '/api/hr/holidays/{id}', 'Remove a holiday (HR settings: edit)', { params: holidayParamsSchema }, { 200: okResponse('Removed', zod.object({})) });
doc(
  'get',
  '/api/hr/day-ledger',
  "Everyone's month summed up: paid days and loss of pay (Attendance: view all)",
  { query: dayLedgerQuerySchema },
  { 200: okResponse('One row per person', ledgerMonthSchema) },
  'What payroll reads. Weekly offs and holidays are paid; absent days, half days and unpaid leave are loss of pay.',
);
doc(
  'get',
  '/api/hr/employees/{userId}/day-ledger',
  "One person's month, day by day, each with the reason (own, or Attendance: view all)",
  { params: dayLedgerParamsSchema, query: dayLedgerQuerySchema },
  { 200: okResponse('Days and summary', dayLedgerSchema) },
);
doc(
  'get',
  '/api/hr/overtime',
  "Everyone's overtime for a month, who worked extra and whose rule pays it (Attendance: view all)",
  { query: dayLedgerQuerySchema },
  { 200: okResponse('One row per person with overtime', overtimeSheetSchema) },
);
doc(
  'get',
  '/api/hr/employees/{userId}/overtime',
  "One person's overtime for a month and whether their rule pays it (own, or Attendance: view all)",
  { params: dayLedgerParamsSchema, query: dayLedgerQuerySchema },
  { 200: okResponse('Hours by kind of day, and the days', overtimeMonthSchema) },
);
doc(
  'put',
  '/api/hr/employees/{userId}/days/{date}/adjust',
  "HR changes one person's day: status, times, overtime, paid or unpaid leave (Attendance: edit all)",
  { params: dayAdjustParamsSchema, body: json(dayAdjustBodySchema) },
  { 200: okResponse('The edit', dayAdjustmentSchema), 409: errorResponse('The month is finalized') },
  'The records stay as they were; payroll and every report read the day with the edit over it.',
);
doc('delete', '/api/hr/employees/{userId}/days/{date}/adjust', 'Undo HR\'s edit of a day', { params: dayAdjustParamsSchema }, { 200: okResponse('Undone', zod.object({})) });
doc('post', '/api/hr/regularizations', 'Ask to correct one of my days', { body: json(requestRegularizationBodySchema) }, {
  200: okResponse('The request', regularizationSchema),
  409: errorResponse('Already asked for that day'),
});
doc(
  'get',
  '/api/hr/regularizations',
  'My correction requests, or the ones I may decide (`view=inbox`)',
  { query: regularizationsQuerySchema },
  { 200: okResponse('Newest first', zod.array(regularizationSchema)) },
  'Team leads decide for their own team (same role); whoever edits all attendance decides for everyone. Nobody decides their own.',
);
doc(
  'post',
  '/api/hr/regularizations/{id}/decide',
  'Approve or reject a correction',
  { params: regularizationParamsSchema, body: json(decideRegularizationBodySchema) },
  { 200: okResponse('The request', regularizationSchema), 403: errorResponse('Not yours to decide'), 409: errorResponse('Already decided') },
  'Approving sets the day exactly as an Admin correction would, marked corrected.',
);
doc('post', '/api/hr/regularizations/{id}/cancel', 'Cancel my own pending request', { params: regularizationParamsSchema }, {
  200: okResponse('The request', regularizationSchema),
});

export interface HrAttendanceUseCases {
  holidays: HolidayUseCases;
  ledger: DayLedgerUseCases;
  /** Overtime with what payroll did with it (paid, held back, dues). */
  overtime: { sheet(month: string): Promise<unknown>; person(viewer: { id: string; canViewAll: boolean }, userId: string, month: string): Promise<unknown> };
  dayAdjust: DayAdjustUseCases;
  regularizations: RegularizationUseCases;
}

/** Adds the Phase 2 routes to the `/api/hr` router (already authenticated). */
export function addHrAttendanceRoutes(router: Router, uc: HrAttendanceUseCases): void {
  const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    const u = req.user;
    const all = (section: 'attendance', level: 'VIEW' | 'EDIT') => can(u.role, section, level) && permission(u.role, section).scope === 'ALL';
    return { id: u.sub, role: u.role, isLead: u.isLead, canViewAll: all('attendance', 'VIEW'), canEditAll: all('attendance', 'EDIT') };
  };
  const h = (fn: (req: Request) => Promise<unknown>, message = 'OK'): RequestHandler =>
    asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const settingsEdit = requireSection('hrSettings', 'EDIT');
  const viewAll: RequestHandler = (req, _res, next) => next(actor(req).canViewAll ? undefined : AppError.forbidden());
  const month = (req: Request) => (req.query as unknown as { month: string }).month;

  router.get('/holidays', validate({ query: holidaysQuerySchema }), h((req) => uc.holidays.list((req.query as unknown as { year: number }).year)));
  router.post('/holidays/bulk', settingsEdit, validate({ body: saveHolidaysBulkBodySchema }), h((req) => uc.holidays.saveMany(actor(req).id, req.body), 'Holidays saved.'));
  router.post('/holidays', settingsEdit, validate({ body: saveHolidayBodySchema }), h((req) => uc.holidays.save(actor(req).id, null, req.body), 'Holiday saved.'));
  router.put(
    '/holidays/:id',
    settingsEdit,
    validate({ params: holidayParamsSchema, body: saveHolidayBodySchema }),
    h((req) => uc.holidays.save(actor(req).id, String(req.params['id']), req.body), 'Holiday saved.'),
  );
  router.delete(
    '/holidays/:id',
    settingsEdit,
    validate({ params: holidayParamsSchema }),
    h(async (req) => {
      await uc.holidays.remove(actor(req).id, String(req.params['id']));
      return {};
    }, 'Holiday removed.'),
  );

  router.get('/day-ledger', viewAll, validate({ query: dayLedgerQuerySchema }), h((req) => uc.ledger.forMonth(month(req))));
  router.get(
    '/employees/:userId/day-ledger',
    validate({ params: dayLedgerParamsSchema, query: dayLedgerQuerySchema }),
    h((req) => uc.ledger.forPerson(actor(req), String(req.params['userId']), month(req))),
  );

  router.get('/overtime', viewAll, validate({ query: dayLedgerQuerySchema }), h((req) => uc.overtime.sheet(month(req))));
  router.get(
    '/employees/:userId/overtime',
    validate({ params: dayLedgerParamsSchema, query: dayLedgerQuerySchema }),
    h((req) => uc.overtime.person(actor(req), String(req.params['userId']), month(req))),
  );

  const editAll: RequestHandler = (req, _res, next) => next(actor(req).canEditAll ? undefined : AppError.forbidden());
  router.put(
    '/employees/:userId/days/:date/adjust',
    editAll,
    validate({ params: dayAdjustParamsSchema, body: dayAdjustBodySchema }),
    h((req) => uc.dayAdjust.set(actor(req).id, String(req.params['userId']), String(req.params['date']), req.body), 'Day saved.'),
  );
  router.delete(
    '/employees/:userId/days/:date/adjust',
    editAll,
    validate({ params: dayAdjustParamsSchema }),
    h(async (req) => {
      await uc.dayAdjust.clear(actor(req).id, String(req.params['userId']), String(req.params['date']));
      return {};
    }, 'Back to the records.'),
  );

  router.post('/regularizations', validate({ body: requestRegularizationBodySchema }), h((req) => uc.regularizations.request(actor(req), req.body), 'Sent for approval.'));
  router.get(
    '/regularizations',
    validate({ query: regularizationsQuerySchema }),
    h((req) => {
      const q = req.query as unknown as zod.infer<typeof regularizationsQuerySchema>;
      return uc.regularizations.list(actor(req), q.view, q.status);
    }),
  );
  router.post(
    '/regularizations/:id/decide',
    validate({ params: regularizationParamsSchema, body: decideRegularizationBodySchema }),
    h((req) => uc.regularizations.decide(actor(req), String(req.params['id']), req.body.decision, req.body.note), 'Decided.'),
  );
  router.post(
    '/regularizations/:id/cancel',
    validate({ params: regularizationParamsSchema }),
    h((req) => uc.regularizations.cancel(actor(req), String(req.params['id'])), 'Cancelled.'),
  );
}
