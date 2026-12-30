import jwt from 'jsonwebtoken';
import { accessTokenPayloadSchema, type AccessTokenPayload, type RoleName } from '@vastu/contracts';
import { env } from '@/config/env.js';

/** Staff requests also check the HR login cutoff in bearerAuthentication. */
export function signAccessToken(userId: string, role: RoleName, isLead = false): string {
  return jwt.sign({ role, ...(isLead && { lead: true }), issuedAtMs: Date.now() }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: env.JWT_ACCESS_TTL_SECONDS,
  });
}

/** Returns the payload, or `null` for anything wrong (bad signature, expired, malformed). */
export function verifyAccessToken(token: string): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
    const parsed = accessTokenPayloadSchema.safeParse(decoded);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
