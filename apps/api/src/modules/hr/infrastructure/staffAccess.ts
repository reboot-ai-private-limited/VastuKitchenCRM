import { DEFAULT_TENANT, EmployeeProfileModel } from './hrSettings.schemas.js';

/** Fresh sign-ins omit issuedAt. A withdrawn exit must not revive earlier sessions. */
export async function staffAccessAllowed(userId: string, issuedAt?: number): Promise<boolean> {
  const profile = await EmployeeProfileModel.findOne({ tenantId: DEFAULT_TENANT, userId })
    .select('status loginDisabledAt sessionsInvalidBefore').lean();
  if (profile?.status === 'EXITED' || (profile?.loginDisabledAt && profile.loginDisabledAt.getTime() <= Date.now())) return false;
  return issuedAt === undefined || !profile?.sessionsInvalidBefore || issuedAt >= profile.sessionsInvalidBefore.getTime();
}
