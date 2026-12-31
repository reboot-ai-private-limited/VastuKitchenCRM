import { expect, it } from 'vitest';
import { canReceiveNotification } from './notificationAccess.js';

it.each([
  ['DESIGNER', 'EMPLOYEE_ROLE_CHANGED', true],
  ['SALES', 'EMPLOYEE_DEPARTMENT_CHANGED', true],
  ['CUSTOMER', 'EMPLOYEE_ROLE_CHANGED', false],
  ['CUSTOMER', 'EMPLOYEE_DEPARTMENT_CHANGED', false],
  ['SALES', 'LEAD_ASSIGNED', true],
  ['TECHNICIAN', 'LEAD_ASSIGNED', true],
  ['HR', 'LEAD_ASSIGNED', false],
  ['TECHNICIAN', 'OPS_STAGE_READY', true],
  ['TECHNICIAN', 'OPS_PAYMENT_RECEIVED', false],
  ['ACCOUNTS', 'OPS_PAYMENT_RECEIVED', true],
  ['CUSTOMER', 'FILE_SHARED', true],
  ['CUSTOMER', 'FILE_ADDED', false],
  ['ADMIN', 'ACCOUNT_DELETION_REQUESTED', true],
] as const)('checks notification access for %s and %s', (role, type, allowed) => {
  expect(canReceiveNotification(role, type)).toBe(allowed);
});
