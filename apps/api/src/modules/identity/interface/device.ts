import type { Request } from 'express';
import { DEVICE_ID_HEADER, DEVICE_NAME_HEADER, OS_VERSION_HEADER } from '@vastu/contracts';
import type { DeviceContext } from '../domain/signIn.js';

const header = (req: Request, name: string, max = 60): string | null => {
  const value = req.headers[name];
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
};

function decoded(value: string | null): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value).slice(0, 80);
  } catch {
    return null;
  }
}

/** A browser says what it is only through its User-Agent; order matters (Edge also says Chrome). */
export function parseUserAgent(ua: string): { platform: string | null; browser: string | null } {
  const platform = /android/i.test(ua)
    ? 'Android'
    : /iphone|ipad|ipod/i.test(ua)
      ? 'iOS'
      : /windows/i.test(ua)
        ? 'Windows'
        : /mac os x/i.test(ua)
          ? 'macOS'
          : /linux/i.test(ua)
            ? 'Linux'
            : null;
  const browser = /edg(e|a|ios)?\//i.test(ua)
    ? 'Edge'
    : /samsungbrowser/i.test(ua)
      ? 'Samsung Internet'
      : /opr\/|opera/i.test(ua)
        ? 'Opera'
        : /firefox|fxios/i.test(ua)
          ? 'Firefox'
          : /chrome|crios/i.test(ua)
            ? 'Chrome'
            : /safari/i.test(ua)
              ? 'Safari'
              : null;
  return { platform, browser };
}

export function deviceOf(req: Request): DeviceContext {
  const id = header(req, DEVICE_ID_HEADER, 64);
  const web = req.headers['x-client'] === 'web';
  const agent = web ? parseUserAgent(header(req, 'user-agent', 400) ?? '') : null;
  const platform = header(req, 'x-platform', 20);
  return {
    deviceId: id && /^[\w-]+$/.test(id) ? id : null,
    deviceName: decoded(header(req, DEVICE_NAME_HEADER, 240)),
    platform: agent ? agent.platform : platform === 'ios' ? 'iOS' : platform === 'android' ? 'Android' : platform,
    osVersion: header(req, OS_VERSION_HEADER, 30),
    browser: agent?.browser ?? null,
    appVersion: header(req, 'x-app-version', 30),
  };
}
