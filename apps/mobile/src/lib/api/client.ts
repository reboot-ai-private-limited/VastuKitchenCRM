import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type { AuthTokensDto } from '@vastu/contracts';
import { API_URL } from '@/lib/config';
import { session } from '@/lib/auth/session';
import { deviceHeaders } from './device';

type Issue = { path?: unknown; message?: string };

function retryAfterMs(res: Response): number | undefined {
  const h = res.headers.get('retry-after');
  if (!h) return undefined;
  const secs = Number(h);
  if (Number.isFinite(secs)) return Math.max(0, secs) * 1000;
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly data?: unknown,
    /** From the Retry-After header on 429/503, in ms. */
    readonly retryAfterMs?: number,
    readonly requestId?: string,
  ) {
    super(message);
  }

  /** Field -> message map from VALIDATION_FAILED responses. */
  get fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    if (this.code !== 'VALIDATION_FAILED' || !Array.isArray(this.data)) return out;
    for (const i of this.data as Issue[]) {
      if (!i || typeof i.message !== 'string') continue;
      const key = Array.isArray(i.path) ? i.path.join('.') : String(i.path ?? '');
      if (!(key in out)) out[key] = i.message;
    }
    return out;
  }
}
/** No HTTP response (offline, timeout). Never signs the user out. */
export class NetworkError extends Error {}
export class RequestTimeoutError extends NetworkError {}

type Opts = {
  anonymous?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Extra headers, e.g. Idempotency-Key / X-Request-Id. */
  headers?: Record<string, string>;
};

const APP_VERSION = Constants.expoConfig?.version ?? '0';
const READ_TIMEOUT_MS = 20_000;
const WRITE_TIMEOUT_MS = 25_000;
const REFRESH_TIMEOUT_MS = 12_000;

async function send<T>(method: string, path: string, body: unknown, token: string | null, o: Opts) {
  if (!API_URL) {
    throw new ApiError(0, 'MISCONFIGURED', 'EXPO_PUBLIC_API_URL is not configured.');
  }
  if (o.signal?.aborted) throw new NetworkError('Request cancelled');
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  o.signal?.addEventListener('abort', onAbort);
  // The timeout covers TLS handshake, headers, and body download over cellular + CDN hops.
  const timeoutMs = o.timeoutMs ?? (method === 'GET' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, timeoutMs);
  function transportError() {
    if (timedOut) {
      const action = path === '/identity/auth/refresh' ? 'Session refresh' : 'The request';
      return new RequestTimeoutError(`${action} timed out after ${timeoutMs / 1000} seconds.`);
    }
    return new NetworkError(o.signal?.aborted ? 'Request cancelled' : 'Cannot reach the server');
  }
  try {
    let res: Response;
    try {
      res = await fetch(API_URL + path, {
        method,
        signal: ctl.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Client': 'mobile',
          'X-App-Version': APP_VERSION,
          'X-Platform': Platform.OS,
          ...(await deviceHeaders()),
          ...o.headers,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw transportError();
    }
    if (res.status === 204) return undefined as T;
    let json: { success?: boolean; code?: string; message?: string; data?: unknown } | null;
    try {
      json = await res.json();
    } catch {
      if (ctl.signal.aborted) throw transportError();
      json = null;
    }
    if (!res.ok || !json?.success) {
      const code = json?.code ?? 'HTTP_ERROR';
      const first = Object.values(new ApiError(res.status, code, '', json?.data).fieldErrors)[0];
      throw new ApiError(
        res.status,
        code,
        first ??
          json?.message ??
          (res.status >= 500 ? 'Something went wrong on our side' : 'Request failed'),
        json?.data,
        retryAfterMs(res),
        res.headers.get('x-request-id') ?? undefined,
      );
    }
    return json.data as T;
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener('abort', onAbort);
  }
}

let refreshing: { generation: number; promise: Promise<boolean> } | null = null;
function refreshTokens(current = session.generation()): Promise<boolean> {
  if (current !== session.generation()) return Promise.resolve(false);
  if (refreshing?.generation === current) return refreshing.promise;
  const promise = (async () => {
    const rt = session.refreshToken();
    if (!rt) return false;
    try {
      const next = await send<AuthTokensDto>(
        'POST',
        '/identity/auth/refresh',
        { refreshToken: rt },
        null,
        { timeoutMs: REFRESH_TIMEOUT_MS },
      );
      return await session.setTokens(next, current);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await session.expire(current);
        return false;
      }
      throw e; // network errors keep the session
    }
  })().finally(() => {
    if (refreshing?.promise === promise) refreshing = null;
  });
  refreshing = { generation: current, promise };
  return promise;
}

export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  o: Opts = {},
): Promise<T> {
  if (o.anonymous) return send<T>(method, path, body, null, o);
  if (o.signal?.aborted) throw new NetworkError('Request cancelled');
  const current = session.generation();
  if (session.needsRefresh()) {
    if (!(await refreshTokens(current))) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Session expired. Please sign in again.');
    }
  }
  if (current !== session.generation())
    throw new ApiError(401, 'UNAUTHENTICATED', 'Session changed.');
  const token = session.accessToken();
  try {
    const result = await send<T>(method, path, body, token, o);
    if (current !== session.generation())
      throw new ApiError(401, 'UNAUTHENTICATED', 'Session changed.');
    return result;
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401 || e.code !== 'UNAUTHENTICATED') throw e;
    if (o.signal?.aborted) throw new NetworkError('Request cancelled');
    if (current !== session.generation()) throw e;
    if (session.accessToken() === token || session.needsRefresh()) {
      if (!(await refreshTokens(current))) throw e;
    }
    if (current !== session.generation()) throw e;
    const result = await send<T>(method, path, body, session.accessToken(), o);
    if (current !== session.generation())
      throw new ApiError(401, 'UNAUTHENTICATED', 'Session changed.');
    return result;
  }
}

/**
 * Starts the access-token refresh at launch, so the first screen's requests find a fresh token
 * instead of each waiting for it. Concurrent requests share the same in-flight refresh.
 */
export function warmSession(): void {
  if (session.refreshToken() && session.needsRefresh()) void refreshTokens().catch(() => undefined);
}

/** Ensures a valid access token for raw streaming `fetch` callers (e.g. SSE). */
export async function ensureAccessToken(): Promise<string | null> {
  const current = session.generation();
  if (session.needsRefresh()) {
    if (!(await refreshTokens(current))) return null;
  }
  return current === session.generation() ? session.accessToken() : null;
}
