import type { RoleName } from '@vastu/contracts';

export interface AccessTokenSignerPort {
  sign(userId: string, role: RoleName, isLead: boolean): { token: string; expiresIn: number };
}
