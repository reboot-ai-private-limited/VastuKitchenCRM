import { loginCutoff } from '../domain/loginCutoff.js';
import { DEFAULT_TENANT, EmployeeProfileModel } from './hrSettings.schemas.js';

export async function employeeHasExited(userId: string): Promise<boolean> {
  return !!(await EmployeeProfileModel.exists({ tenantId: DEFAULT_TENANT, userId, status: 'EXITED' }));
}

/** Fresh sign-ins omit issuedAt. A withdrawn exit must not revive earlier sessions. */
export async function staffAccessAllowed(userId: string, issuedAt?: number): Promise<boolean> {
  const profile = await EmployeeProfileModel.findOne({ tenantId: DEFAULT_TENANT, userId })
    .select('status lastWorkingDay loginDisabledAt sessionsInvalidBefore').lean();
  const cutoff = loginCutoff(profile);
  if (profile?.status === 'EXITED' || (cutoff && cutoff.getTime() <= Date.now())) return false;
  return issuedAt === undefined || !profile?.sessionsInvalidBefore || issuedAt >= profile.sessionsInvalidBefore.getTime();
}
