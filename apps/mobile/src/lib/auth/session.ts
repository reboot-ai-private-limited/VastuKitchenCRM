import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import type { LoginResponseDto, UserDto } from '@vastu/contracts';

// SecureStore keys allow only letters, digits, '.', '-', '_'.
const RT_KEY = 'auth.refreshToken';
const USER_KEY = 'auth.user';
const EARLY_MS = 30_000;

type State = { status: 'booting' | 'signedOut' | 'signedIn'; user: UserDto | null };

let state: State = { status: 'booting', user: null };
let accessToken: string | null = null;
let expiresAt = 0;
let refreshToken: string | null = null;
let expiredFlag = false;
let generation = 0;
let storageQueue: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = storageQueue.then(operation);
  storageQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function emit(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

/** Never cache pay data on the device. */
function slim(user: UserDto): UserDto {
  const { fixedSalary: _omit, ...rest } = user as UserDto & { fixedSalary?: number };
  return rest as UserDto;
}

/** One-shot: true once after a forced logout (refresh token rejected). */
export function consumeSessionExpired(): boolean {
  const v = expiredFlag;
  expiredFlag = false;
  return v;
}

export const session = {
  getState: () => state,
  accessToken: () => accessToken,
  refreshToken: () => refreshToken,
  generation: () => generation,
  needsRefresh: () => !accessToken || Date.now() >= expiresAt - EARLY_MS,

  /** Restore from SecureStore. Signed in immediately with the cached user (offline-first). */
  restore() {
    const current = generation;
    return serialize(async () => {
      try {
        const [rt, rawUser] = await Promise.all([
          SecureStore.getItemAsync(RT_KEY),
          SecureStore.getItemAsync(USER_KEY),
        ]);
        if (generation !== current) return;
        if (!rt) return emit({ status: 'signedOut', user: null });
        refreshToken = rt;
        let user: UserDto | null = null;
        try {
          user = rawUser ? slim(JSON.parse(rawUser) as UserDto) : null;
        } catch {
          user = null;
        }
        if (!user) {
          // Token without a usable cached user: unusable session, drop the token.
          refreshToken = null;
          await Promise.all([
            SecureStore.deleteItemAsync(RT_KEY),
            SecureStore.deleteItemAsync(USER_KEY),
          ]).catch(() => undefined);
          if (generation !== current) return;
          return emit({ status: 'signedOut', user: null });
        }
        emit({ status: 'signedIn', user });
      } catch {
        if (generation !== current) return;
        refreshToken = null;
        emit({ status: 'signedOut', user: null });
      }
    });
  },

  set(res: LoginResponseDto) {
    const current = ++generation;
    accessToken = null;
    refreshToken = null;
    expiresAt = 0;
    return serialize(async () => {
      if (generation !== current) return;
      // Persist the rotated refresh token BEFORE the new access token is used.
      if (res.refreshToken) {
        await SecureStore.setItemAsync(RT_KEY, res.refreshToken);
        if (generation !== current) return;
        refreshToken = res.refreshToken;
      }
      const user = slim(res.user);
      await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user));
      if (generation !== current) return;
      accessToken = res.accessToken;
      expiresAt = Date.now() + res.expiresIn * 1000;
      emit({ status: 'signedIn', user });
    });
  },

  setTokens(t: { accessToken: string; refreshToken?: string; expiresIn: number }, current: number) {
    return serialize(async () => {
      if (generation !== current) return false;
      if (t.refreshToken) {
        await SecureStore.setItemAsync(RT_KEY, t.refreshToken);
        if (generation !== current) return false;
        refreshToken = t.refreshToken;
      }
      accessToken = t.accessToken;
      expiresAt = Date.now() + t.expiresIn * 1000;
      return true;
    });
  },

  updateUser(user: UserDto) {
    if (state.status !== 'signedIn') return;
    const current = generation;
    const slimmed = slim(user);
    return serialize(async () => {
      if (generation !== current) return;
      await SecureStore.setItemAsync(USER_KEY, JSON.stringify(slimmed));
      if (generation !== current) return;
      emit({ status: 'signedIn', user: slimmed });
    });
  },

  /** Forced logout (refresh rejected): clear and remember to tell the user once. */
  async expire(current: number) {
    if (generation !== current) return;
    await session.clear(current, true);
  },

  clear(expected?: number, expired = false) {
    if (expected !== undefined && generation !== expected) return Promise.resolve();
    if (expired) expiredFlag = true;
    ++generation;
    accessToken = null;
    refreshToken = null;
    expiresAt = 0;
    emit({ status: 'signedOut', user: null });
    return serialize(async () => {
      await Promise.all([
        SecureStore.deleteItemAsync(RT_KEY),
        SecureStore.deleteItemAsync(USER_KEY),
      ]).catch(() => undefined);
    });
  },
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useSession(): State {
  return useSyncExternalStore(subscribe, session.getState, session.getState);
}
