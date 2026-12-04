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
import type { PunchSyncUseCases } from '../application/usecases/punchSync.usecases.js';

const security = [{ bearerAuth: [] }];
const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (method: 'get' | 'post' | 'put', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Biometric'], security, summary, ...(request ? { request } : {}), responses } as never);

doc('get', '/api/hr/locations', 'Work locations with their machine and people counts (any signed-in staff)', undefined, { 200: okResponse('Locations', z.array(workLocationSchema)) });
doc('post', '/api/hr/locations', 'Add a work location (HR settings: edit)', { body: json(saveWorkLocationBodySchema) }, { 200: okResponse('The location', workLocationSchema), 409: errorResponse('Name already used') });
doc('put', '/api/hr/locations/{id}', 'Change a work location (HR settings: edit)', { params: workLocationParamsSchema, body: json(saveWorkLocationBodySchema) }, { 200: okResponse('The location', workLocationSchema), 404: errorResponse('No such location'), 409: errorResponse('Name used, or people still work there') });
doc('get', '/api/hr/biometric/status', 'Which biometric service is connected', undefined, { 200: okResponse('Status', biometricProviderSchema) });
doc('get', '/api/hr/biometric/devices', 'Biometric machines and where they are (any signed-in staff)', undefined, { 200: okResponse('Machines', z.array(biometricDeviceSchema)) });
doc('post', '/api/hr/biometric/devices/sync', 'Read the machines from the biometric service (HR settings: edit)', undefined, { 200: okResponse('What was found', syncDevicesResultSchema), 503: errorResponse('Service not connected or unreachable') });
doc('put', '/api/hr/biometric/devices/{id}', 'Place a machine at a location (HR settings: edit)', { params: deviceParamsSchema, body: json(assignDeviceBodySchema) }, { 200: okResponse('The machine', biometricDeviceSchema), 404: errorResponse('No such machine') });
doc('get', '/api/hr/employees/{userId}/biometric', "A person's location and machine ID (Employees: view)", { params: onboardingParamsSchema }, { 200: okResponse('Their record', employeeBiometricSchema) });
doc('put', '/api/hr/employees/{userId}/biometric', 'Set a person’s location, or type in their machine ID (Employees: edit)', { params: onboardingParamsSchema, body: json(setEmployeeBiometricBodySchema) }, { 200: okResponse('Their record', employeeBiometricSchema), 409: errorResponse('ID already in use') });
doc('post', '/api/hr/employees/{userId}/biometric/enrol', 'Put a person on a machine, adding them at the biometric service first if needed (Employees: edit)', { params: onboardingParamsSchema, body: json(enrolBodySchema) }, { 200: okResponse('What happened', enrolResultSchema), 400: errorResponse('No mobile number'), 503: errorResponse('Service not connected or unreachable') });
doc('post', '/api/hr/biometric/punches/sync', 'Bring punches from the biometric service into attendance (Attendance: edit)', { body: json(syncPunchesBodySchema) }, { 200: okResponse('What was imported', punchSyncSchema), 400: errorResponse('Bad date range'), 503: errorResponse('Service not connected or unreachable') });
doc('get', '/api/hr/biometric/punches/last', 'The last punch import, with punches from people not linked here (Attendance: edit)', undefined, { 200: okResponse('The last import, or null', punchSyncSchema.nullable()) });

export function addHrBiometricRoutes(router: Router, locations: WorkLocationUseCases, bio: BiometricUseCases, punches: PunchSyncUseCases): void {
  const h = (fn: (req: Request) => Promise<unknown> | unknown, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const actorId = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    return req.user.sub;
  };
  const settingsEdit = requireSection('hrSettings', 'EDIT');
  const employeesView = requireSection('employees', 'VIEW');
  const employeesEdit = requireSection('employees', 'EDIT');
  const uid = (req: Request) => String(req.params['userId']);

  router.get('/locations', h(() => locations.list()));
  router.post('/locations', settingsEdit, validate({ body: saveWorkLocationBodySchema }), h((req) => locations.create(actorId(req), req.body), 'Location added.'));
  router.put('/locations/:id', settingsEdit, validate({ params: workLocationParamsSchema, body: saveWorkLocationBodySchema }), h((req) => locations.update(actorId(req), String(req.params['id']), req.body), 'Saved.'));

  router.get('/biometric/status', h(() => bio.status()));
  router.get('/biometric/devices', h(() => bio.listDevices()));
  router.post('/biometric/devices/sync', settingsEdit, h((req) => bio.sync(actorId(req)), 'Machines refreshed.'));
  router.put('/biometric/devices/:id', settingsEdit, validate({ params: deviceParamsSchema, body: assignDeviceBodySchema }), h((req) => bio.assign(actorId(req), String(req.params['id']), req.body), 'Saved.'));

  const attendanceEdit = requireSection('attendance', 'EDIT');
  router.post('/biometric/punches/sync', attendanceEdit, validate({ body: syncPunchesBodySchema }), h((req) => punches.sync(actorId(req), req.body), 'Punches imported.'));
  router.get('/biometric/punches/last', attendanceEdit, h(() => punches.last()));

  router.get('/employees/:userId/biometric', employeesView, validate({ params: onboardingParamsSchema }), h((req) => bio.forEmployee(uid(req))));
  router.put('/employees/:userId/biometric', employeesEdit, validate({ params: onboardingParamsSchema, body: setEmployeeBiometricBodySchema }), h((req) => bio.setForEmployee(actorId(req), uid(req), req.body), 'Saved.'));
  router.post('/employees/:userId/biometric/enrol', employeesEdit, validate({ params: onboardingParamsSchema, body: enrolBodySchema }), h((req) => bio.enrol(actorId(req), uid(req), req.body.deviceId)));
}
