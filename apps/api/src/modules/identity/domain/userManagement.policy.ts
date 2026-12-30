import type { RoleName, StaffRole } from '@vastu/contracts';

/**
 * Roles HR may create and edit. Admin and HR accounts are Admin-only, so HR cannot self-promote.
 * The operations departments are ordinary staff, so HR manages them too.
 */
const HR_MANAGEABLE: readonly RoleName[] = [
  'SALES',
  'DESIGNER',
  'TECHNICIAN',
  'OFFICE',
  'ESTIMATION',
  'PRODUCTION',
  'WORKER',
  'FACTORY',
  'DISPATCH',
  'ACCOUNTS',
  'INSTALLATION',
];

/**
 * Who is managing accounts. `isSuper` = an ADMIN with the lead flag (Super admin). While no Super
 * admin exists yet, every Admin counts as one, so an older install is never locked out.
 */
export interface Manager {
  role: RoleName;
  isSuper: boolean;
}

/** May `actor` give an account this role (create it, or change someone to it)? */
export function canAssignRole(actor: Manager, role: StaffRole): boolean {
  if (actor.role === 'ADMIN') return role !== 'ADMIN' || actor.isSuper;
  if (actor.role === 'HR') return HR_MANAGEABLE.includes(role);
  return false;
}

/** Login-only accounts (no HR profile) are created by an Admin and nobody else, HR included. */
export function canCreateAccount(actor: Manager): boolean {
  return actor.role === 'ADMIN';
}

/** May `actor` edit or reset the password of an existing account that has `targetRole`? */
export function canManageUser(actor: Manager, targetRole: RoleName): boolean {
  if (actor.role === 'ADMIN') return targetRole !== 'ADMIN' || actor.isSuper;
  if (actor.role === 'HR') return HR_MANAGEABLE.includes(targetRole);
  return false;
}

/** May `actor` turn the lead flag on/off for an account with `role`? On ADMIN it means Super admin. */
export function canSetLead(actor: Manager, role: RoleName): boolean {
  if (role === 'ADMIN') return actor.role === 'ADMIN' && actor.isSuper;
  return canManageUser(actor, role);
}
