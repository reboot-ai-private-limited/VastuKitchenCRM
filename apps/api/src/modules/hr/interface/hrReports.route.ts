import type { Router } from 'express';
import { employeeRegisterSchema } from '@vastu/contracts';
import { requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import type { HrReportUseCases } from '../application/usecases/reports.usecases.js';

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/hr/reports/employee-register',
  tags: ['HR / Reports'],
  security: [{ bearerAuth: [] }],
  summary: 'Everyone with their employment and exit details (Employees: view)',
  responses: { 200: okResponse('One row per person', employeeRegisterSchema) },
} as never);

export function addHrReportRoutes(router: Router, reports: HrReportUseCases): void {
  router.get(
    '/reports/employee-register',
    requireSection('employees', 'VIEW'),
    asyncHandler(async (req, res) => sendSuccess(req, res, await reports.employeeRegister(), 'OK')),
  );
}
