import type { AccessStatus, SignInDeviceDto, SignInFilter } from '@vastu/contracts';

export const STATUS_LABEL: Record<AccessStatus, string> = {
  NO_LOGIN: 'No login',
  NEVER: 'Never signed in',
  WEB: 'Web only',
  APP: 'App',
  BOTH: 'Web and app',
};

export const STATUS_TONE: Record<AccessStatus, string> = {
  NO_LOGIN: 'bg-secondary text-muted-foreground',
  NEVER: 'bg-warning-soft text-warning',
  WEB: 'bg-secondary text-secondary-foreground',
  APP: 'bg-primary-soft text-primary',
  BOTH: 'bg-primary-soft text-primary',
};

export const FILTER_LABEL: Record<SignInFilter, string> = {
  all: 'Everyone',
  never: 'Never signed in',
  web_only: 'Web only',
  app: 'Uses the app',
  inactive: 'Inactive 30 days',
};

/** "Pixel 8 · Android 16 · app 1.2", or "Chrome on Windows". */
export function describeDevice(d: SignInDeviceDto): string {
  if (d.client === 'web') {
    const where = [d.browser ?? 'Web browser', d.platform].filter(Boolean).join(' on ');
    return d.browser || d.platform ? where : 'Web (unknown browser)';
  }
  const os = [d.platform, d.osVersion].filter(Boolean).join(' ');
  const parts = [d.deviceName, os, d.appVersion && `app ${d.appVersion}`].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'App (unknown device)';
}
