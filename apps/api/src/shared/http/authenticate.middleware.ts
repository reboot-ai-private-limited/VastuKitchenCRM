import type { RequestHandler } from 'express';
import { AppError } from '@/shared/errors/AppError.js';
import { verifyAccessToken } from './jwt.util.js';

export function bearerAuthentication(optional: boolean): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
    const payload = token ? verifyAccessToken(token) : null;
    const finish = (allowed: boolean) => {
      if (!payload || !allowed) return optional ? next() : next(AppError.unauthenticated());
      req.user = { sub: payload.sub, role: payload.role, isLead: payload.lead ?? false };
      next();
    };

    if (payload?.role === 'WORKER') return finish(false);
    const check = req.app.locals.staffAccessAllowed as ((id: string, issuedAt: number) => Promise<boolean>) | undefined;
    if (!payload || payload.role === 'CUSTOMER' || !check) return finish(true);
    void check(payload.sub, payload.issuedAtMs ?? payload.iat * 1000).then(finish, next);
  };
}

export const authenticate = bearerAuthentication(false);
