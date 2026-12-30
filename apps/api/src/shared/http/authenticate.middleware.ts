import type { PermissionOverrides, RoleName } from '@vastu/contracts';
import { withPermissions } from '../access/permissions.js';
import type { RequestHandler } from 'express';
import { AppError } from '@/shared/errors/AppError.js';
import { verifyAccessToken } from './jwt.util.js';

export function bearerAuthentication(optional: boolean): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
    const payload = token ? verifyAccessToken(token) : null;
    const finish = (allowed: boolean | PermissionOverrides) => {
      if (!payload || !allowed) return optional ? next() : next(AppError.unauthenticated());
      req.user = { sub: payload.sub, role: payload.role, isLead: payload.lead ?? false };
      withPermissions(payload.role, typeof allowed === 'object' ? allowed : {}, next);
    };

    if (payload?.role === 'WORKER') return finish(false);
    const check = req.app.locals.staffAccessAllowed as ((id: string, issuedAt: number, role: RoleName, lead: boolean) => Promise<boolean | PermissionOverrides>) | undefined;
    if (!payload || payload.role === 'CUSTOMER' || !check) return finish(true);
    void check(payload.sub, payload.issuedAtMs ?? payload.iat * 1000, payload.role, payload.lead ?? false).then(finish, next);
  };
}

export const authenticate = bearerAuthentication(false);
