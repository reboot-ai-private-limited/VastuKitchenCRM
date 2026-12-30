/** Midnight IST immediately following the last working day. */
export function scheduledCutoff(lastWorkingDay: string): Date {
  const midnight = new Date(lastWorkingDay + 'T00:00:00+05:30');
  midnight.setUTCDate(midnight.getUTCDate() + 1);
  return midnight;
}

/** Older notices have no explicit cutoff. Derive it without updating the profile. */
export function loginCutoff(profile?: {
  status: string;
  loginDisabledAt?: Date | null;
  lastWorkingDay: string | null;
} | null): Date | null {
  if (profile?.loginDisabledAt) return profile.loginDisabledAt;
  return profile?.status === 'NOTICE' && profile.lastWorkingDay
    ? scheduledCutoff(profile.lastWorkingDay)
    : null;
}
