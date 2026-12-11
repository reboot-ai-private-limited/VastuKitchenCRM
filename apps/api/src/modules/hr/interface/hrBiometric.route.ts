import type { Request, RequestHandler, Router } from 'express';
import { z } from 'zod';
import {
  assignDeviceBodySchema,
  biometricDeviceSchema,
  biometricProviderSchema,
  deviceParamsSchema,
  employeeBiometricSchema,
  enrolBodySchema,
  enrolResultSchema,
  onboardingParamsSchema,
  punchSyncSchema,
  syncPunchesBodySchema,
  devicePeopleQuerySchema,
  devicePeopleSchema,
  linkBiometricBodySchema,
  linkBiometricResultSchema,
  providerPersonSchema,
  punchPushParamsSchema,
  punchPushSchema,
  writeBackSchema,
  saveWorkLocationBodySchema,
  setEmployeeBiometricBodySchema,
  syncDevicesResultSchema,
  workLocationParamsSchema,
  workLocationSchema,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { BiometricUseCases, WorkLocationUseCases } from '../application/usecases/biometric.usecases.js';
import type { PunchPushUseCases } from '../application/usecases/punchPush.usecases.js';
import type { PunchSyncUseCases } from '../application/usecases/punchSync.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'post' | 'put' | 'delete', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Biometric'], security, summary, ...(request ? { request } : {}), responses } as never);

doc('get', '/api/hr/locations', 'Work locations with their machine and people counts (any signed-in staff)', undefined, { 200: okResponse('Locations', z.array(workLocationSchema)) });
doc('post', '/api/hr/locations', 'Add a work location (HR settings: edit)', { body: json(saveWorkLocationBodySchema) }, { 200: okResponse('The location', workLocationSchema), 409: errorResponse('Name already used') });
doc('delete', '/api/hr/locations/{id}', 'Delete a work location with no people or machines (Super admin only)', { params: workLocationParamsSchema }, { 200: okResponse('Deleted', z.null()), 403: errorResponse('Not a Super admin'), 404: errorResponse('No such location'), 409: errorResponse('People or machines are still there') });
doc('put', '/api/hr/locations/{id}', 'Change a work location (HR settings: edit)', { params: workLocationParamsSchema, body: json(saveWorkLocationBodySchema) }, { 200: okResponse('The location', workLocationSchema), 404: errorResponse('No such location'), 409: errorResponse('Name used, or people still work there') });
doc('get', '/api/hr/biometric/status', 'Which biometric service is connected', undefined, { 200: okResponse('Status', biometricProviderSchema) });
doc('get', '/api/hr/biometric/devices', 'Biometric machines and where they are (any signed-in staff)', undefined, { 200: okResponse('Machines', z.array(biometricDeviceSchema)) });
doc('post', '/api/hr/biometric/devices/sync', 'Read the machines from the biometric service (HR settings: edit)', undefined, { 200: okResponse('What was found', syncDevicesResultSchema), 503: errorResponse('Service not connected or unreachable') });
doc('put', '/api/hr/biometric/devices/{id}', 'Place a machine at a location (HR settings: edit)', { params: deviceParamsSchema, body: json(assignDeviceBodySchema) }, { 200: okResponse('The machine', biometricDeviceSchema), 404: errorResponse('No such machine') });
doc('get', '/api/hr/employees/{userId}/biometric', "A person's location and machine ID (Employees: view)", { params: onboardingParamsSchema }, { 200: okResponse('Their record', employeeBiometricSchema) });
doc('put', '/api/hr/employees/{userId}/biometric', 'Set a person’s location, or type in their machine ID (Employees: edit)', { params: onboardingParamsSchema, body: json(setEmployeeBiometricBodySchema) }, { 200: okResponse('Their record', employeeBiometricSchema), 409: errorResponse('ID already in use') });
doc('post', '/api/hr/employees/{userId}/biometric/enrol', 'Put a person on a machine, adding them at the biometric service first if needed (Employees: edit)', { params: onboardingParamsSchema, body: json(enrolBodySchema) }, { 200: okResponse('What happened', enrolResultSchema), 400: errorResponse('No mobile number'), 503: errorResponse('Service not connected or unreachable') });
doc('get', '/api/hr/biometric/people', 'Everyone at the biometric service (Employees: view)', {}, { 200: okResponse('People, linked or not', providerPersonSchema.array()) });
doc('get', '/api/hr/biometric/devices/{id}/people', 'Everyone on one machine with a day of punches (Employees: view)', { params: deviceParamsSchema, query: devicePeopleQuerySchema }, { 200: okResponse('The machine', devicePeopleSchema) });
doc('post', '/api/hr/employees/{userId}/biometric/link', 'Say who an employee is at the biometric service (Employees: edit)', { params: onboardingParamsSchema, body: json(linkBiometricBodySchema) }, { 200: okResponse('Linked', linkBiometricResultSchema) });
doc('delete', '/api/hr/employees/{userId}/biometric/link', 'Remove that link (Employees: edit)', { params: onboardingParamsSchema }, { 200: okResponse('Unlinked', employeeBiometricSchema) });
doc('get', '/api/hr/employees/{userId}/biometric/write-back', 'Whether a correction for this person goes to the biometric service (Attendance: edit)', { params: onboardingParamsSchema }, { 200: okResponse('Linked and sending', writeBackSchema) });
doc('get', '/api/hr/biometric/pushes', 'Corrections sent back to the biometric service (Attendance: edit)', undefined, { 200: okResponse('Latest first', punchPushSchema.array()) });
doc('post', '/api/hr/biometric/pushes/{userId}/{date}/retry', 'Send one day again (Attendance: edit)', { params: punchPushParamsSchema }, { 200: okResponse('Latest first', punchPushSchema.array()) });
doc('post', '/api/hr/biometric/punches/sync', 'Bring punches from the biometric service into attendance (Attendance: edit)', { body: json(syncPunchesBodySchema) }, { 200: okResponse('What was imported', punchSyncSchema), 400: errorResponse('Bad date range'), 503: errorResponse('Service not connected or unreachable') });
doc('get', '/api/hr/biometric/punches/last', 'The last punch import, with punches from people not linked here (Attendance: edit)', undefined, { 200: okResponse('The last import, or null', punchSyncSchema.nullable()) });

export function addHrBiometricRoutes(router: Router, locations: WorkLocationUseCases, bio: BiometricUseCases, punches: PunchSyncUseCases, pushes: PunchPushUseCases): void {
  const h = (fn: (req: Request) => Promise<unknown> | unknown, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const actorId = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    return req.user.sub;
  };
  const settingsEdit = requireSection('hrSettings', 'EDIT');
  const employeesView = requireSection('employees', 'VIEW');
  const employeesEdit = requireSection('employees', 'EDIT');
  const superAdminOnly: RequestHandler = (req, _res, next) => {
    if (!req.user) return next(AppError.unauthenticated());
    if (req.user.role !== 'ADMIN' || !req.user.isLead) return next(AppError.forbidden('Only a Super admin can delete this.'));
    next();
  };
  const uid = (req: Request) => String(req.params['userId']);

  router.get('/locations', h(() => locations.list()));
  router.post('/locations', settingsEdit, validate({ body: saveWorkLocationBodySchema }), h((req) => locations.create(actorId(req), req.body), 'Location added.'));
  router.put('/locations/:id', settingsEdit, validate({ params: workLocationParamsSchema, body: saveWorkLocationBodySchema }), h((req) => locations.update(actorId(req), String(req.params['id']), req.body), 'Saved.'));
  router.delete('/locations/:id', settingsEdit, superAdminOnly, validate({ params: workLocationParamsSchema }), h(async (req) => { await locations.remove(actorId(req), String(req.params['id'])); return null; }, 'Deleted.'));

  router.get('/biometric/status', h(() => bio.status()));
  router.get('/biometric/devices', h(() => bio.listDevices()));
  router.post('/biometric/devices/sync', settingsEdit, h((req) => bio.sync(actorId(req)), 'Machines refreshed.'));
  router.put('/biometric/devices/:id', settingsEdit, validate({ params: deviceParamsSchema, body: assignDeviceBodySchema }), h((req) => bio.assign(actorId(req), String(req.params['id']), req.body), 'Saved.'));

  const attendanceEdit = requireSection('attendance', 'EDIT');
  router.post('/biometric/punches/sync', attendanceEdit, validate({ body: syncPunchesBodySchema }), h((req) => punches.sync(actorId(req), req.body), 'Punches imported.'));
  router.get('/biometric/punches/last', attendanceEdit, h(() => punches.last()));

  router.get('/employees/:userId/biometric', employeesView, validate({ params: onboardingParamsSchema }), h((req) => bio.forEmployee(uid(req))));
  router.put('/employees/:userId/biometric', employeesEdit, validate({ params: onboardingParamsSchema, body: setEmployeeBiometricBodySchema }), h((req) => bio.setForEmployee(actorId(req), uid(req), req.body), 'Saved.'));
  router.get('/employees/:userId/biometric/write-back', attendanceEdit, validate({ params: onboardingParamsSchema }), h((req) => pushes.preview(uid(req))));
  router.get('/biometric/pushes', attendanceEdit, h(() => pushes.recent()));
  router.post('/biometric/pushes/:userId/:date/retry', attendanceEdit, validate({ params: punchPushParamsSchema }), h(async (req) => {
    await pushes.push(uid(req), String(req.params['date']));
    return pushes.recent();
  }, 'Tried again.'));
  router.get('/biometric/people', employeesView, h(() => bio.listProviderPeople()));
  router.get('/biometric/devices/:id/people', employeesView, validate({ params: deviceParamsSchema, query: devicePeopleQuerySchema }), h((req) => bio.devicePeople(String(req.params['id']), req.query['date'] as string | undefined)));
  router.post('/employees/:userId/biometric/link', employeesEdit, validate({ params: onboardingParamsSchema, body: linkBiometricBodySchema }), h(async (req) => {
    const biometric = await bio.link(actorId(req), uid(req), req.body);
    // The link stands even if the service cannot be read just now; the scheduled import catches up.
    const imported = await punches.importFor(actorId(req), uid(req)).catch(() => null);
    return { biometric, imported };
  }, 'Linked.'));
  router.delete('/employees/:userId/biometric/link', employeesEdit, validate({ params: onboardingParamsSchema }), h((req) => bio.unlink(actorId(req), uid(req)), 'Unlinked.'));
  router.post('/employees/:userId/biometric/enrol', employeesEdit, validate({ params: onboardingParamsSchema, body: enrolBodySchema }), h((req) => bio.enrol(actorId(req), uid(req), req.body.deviceId)));
}
