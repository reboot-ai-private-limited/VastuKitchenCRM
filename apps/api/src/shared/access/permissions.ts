import { AsyncLocalStorage } from 'node:async_hooks';
import type { PermissionOverrides } from '@vastu/contracts';
import type { RequestHandler } from 'express';
import {
  DEFAULT_MATRIX,
  atLeast,
  permissionOf,
  type AccessLevel,
  type Permission,
  type PermissionMatrix,
  type RoleName,
  type Section,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';

/**
 * The roles & permissions matrix, held in memory for request-time checks (it is tiny and read on
 * every request). The `access` module loads it at start-up and replaces it whenever the Admin
 * saves; until then — and in tests — the defaults apply, which are exactly the old fixed rules.
 */
let current: PermissionMatrix = DEFAULT_MATRIX;

export function useMatrix(matrix: PermissionMatrix): void {
  current = matrix;
}

export function currentMatrix(): PermissionMatrix {
  return current;
}

// Bind the caller's overrides to this request, never mutate the company matrix.
const access = new AsyncLocalStorage<{ role: RoleName; overrides: PermissionOverrides }>();
export function withPermissions<T>(role: RoleName, overrides: PermissionOverrides, fn: () => T): T {
  return access.run({ role, overrides }, fn);
}

export function individualPermission(role: RoleName, section: Section): Permission | undefined {
  const caller = access.getStore();
  if (caller?.role !== role || role === 'ADMIN' || role === 'CUSTOMER' || role === 'WORKER') return;
  const cell = caller.overrides[section];
  return cell?.level === 'NONE' ? { level: 'NONE', scope: 'OWN' } : cell;
}

export function permission(role: RoleName, section: Section): Permission {
  const cell = individualPermission(role, section) ?? permissionOf(current, role, section);
  if (role === 'DESIGNER' && ['proposals', 'payments', 'visits'].includes(section))
    return { level: 'NONE', scope: 'OWN' };
  if (role === 'MEASUREMENT') {
    if (section === 'leads') return { level: cell.level, scope: 'OWN' };
    if (['proposals', 'payments', 'visits'].includes(section)) return { level: 'NONE', scope: 'OWN' };
  }
  return cell;
}

export function can(role: RoleName, section: Section, level: AccessLevel = 'VIEW'): boolean {
  return atLeast(permission(role, section).level, level);
}

/** Never sees money: project value, payment status and amounts. */
export const hidesMoney = (role: RoleName): boolean => !can(role, 'payments', 'VIEW');

/**
 * Route gate by section, used in ROUTE files (like `requireRole`). Put it after `authenticate`.
 * Read-only routes ask for VIEW, changes for EDIT.
 */
export function requireSection(section: Section, level: AccessLevel = 'VIEW'): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(AppError.unauthenticated());
    if (!can(req.user.role, section, level)) return next(AppError.forbidden());
    next();
  };
}

/** Like `requireSection`, for pages more than one section opens (Warehouse: its own, or Stocks). */
export function requireAnySection(sections: readonly Section[], level: AccessLevel = 'VIEW'): RequestHandler {
  return (req, _res, next) => {
    const role = req.user?.role;
    if (!role) return next(AppError.unauthenticated());
    if (!sections.some((s) => can(role, s, level))) return next(AppError.forbidden());
    next();
  };
}

/**
 * Section gate for routes customers share with staff (projects, complaints, documents). A customer
 * is let through: they are not in the matrix, and the use case limits them to their own records.
 * Staff need VIEW to read and EDIT to change, unless `level` says otherwise.
 */
export function staffSection(section: Section, level?: AccessLevel): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(AppError.unauthenticated());
    const { role } = req.user;
    const need = level ?? (req.method === 'GET' || req.method === 'HEAD' ? 'VIEW' : 'EDIT');
    if (role !== 'CUSTOMER' && !can(role, section, need)) return next(AppError.forbidden());
    next();
  };
}
