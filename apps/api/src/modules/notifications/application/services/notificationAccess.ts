import type { NotificationType, RoleName, Section } from '@vastu/contracts';
import { can } from '@/shared/access/permissions.js';

const sectionByPrefix: Readonly<Record<string, Section>> = {
  LEAD: 'leads',
  PROPOSAL: 'proposals',
  FILE: 'projects',
  PROJECT: 'projects',
  COMPLAINT: 'complaints',
  TODO: 'todos',
  OPS: 'production',
};

const customerTypes = new Set<NotificationType>([
  'FILE_SHARED',
  'PROJECT_POST',
  'PROJECT_COMMENT',
  'PROJECT_CLOSED',
  'COMPLAINT_RESOLVED',
  'COMPLAINT_COMMENT',
  'COMPLAINT_CLOSED',
]);

export function canReceiveNotification(role: RoleName, type: NotificationType): boolean {
  if (role === 'ADMIN') return true;
  if (role === 'CUSTOMER') return customerTypes.has(type);
  if (type === 'EMPLOYEE_ROLE_CHANGED' || type === 'EMPLOYEE_DEPARTMENT_CHANGED') return true;
  const [prefix] = type.split('_');
  const section = sectionByPrefix[prefix ?? ''];
  if (section === undefined || !can(role, section)) return false;
  if (type.startsWith('OPS_PAYMENT_') || type === 'OPS_READY_FOR_PAYMENT')
    return can(role, 'payments');
  return true;
}
