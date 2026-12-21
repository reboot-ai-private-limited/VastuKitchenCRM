import type { ClientKind, SIGN_IN_METHODS } from '@vastu/contracts';

export type SignInMethod = (typeof SIGN_IN_METHODS)[number];

/** What the request says about the handset or browser it came from. */
export interface DeviceContext {
  /** The install's own id; null from builds that do not send one. */
  deviceId: string | null;
  deviceName: string | null;
  platform: string | null;
  osVersion: string | null;
  browser: string | null;
  appVersion: string | null;
}

/** One person on one number on one install. */
export interface SignInRecord extends Omit<DeviceContext, 'deviceId'> {
  id: string;
  userId: string;
  phone: string | null;
  deviceId: string;
  client: ClientKind;
  method: SignInMethod | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  signInCount: number;
}

export interface SignInSighting {
  userId: string;
  phone: string | null;
  client: ClientKind;
  /** Null for a session refresh: they were seen, but did not sign in again. */
  method: SignInMethod | null;
  device: DeviceContext | null;
  at: Date;
}

export interface SignInRepositoryPort {
  record(sighting: SignInSighting): Promise<void>;
  forUsers(userIds: string[]): Promise<SignInRecord[]>;
  removeForUser(userId: string): Promise<void>;
}
