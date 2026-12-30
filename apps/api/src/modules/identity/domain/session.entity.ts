import type { ClientKind } from '@vastu/contracts';

/** One signed-in device. Holds only the HASH of its refresh token. */
export interface Session {
  id: string;
  userId: string;
  tokenHash: string;
  client: ClientKind;
  /** The number signed in with, and the install; null on rows from before they were recorded. */
  phone: string | null;
  deviceId: string | null;
  /** One id per login, carried through every refresh. A replay revokes only this chain, not the user's other devices. Null on rows from before families existed. */
  family: string | null;
  createdAt?: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  /** Set when the token was spent by a refresh (not by logout/revoke-all): only these may be replayed in the grace window. */
  rotatedAt: Date | null;
  /** Set when the one allowed grace replay was used. */
  graceUsedAt: Date | null;
}

export type NewSession = Omit<Session, 'id' | 'revokedAt' | 'rotatedAt' | 'graceUsedAt' | 'family' | 'phone' | 'deviceId'> & {
  family: string;
  phone?: string | null;
  deviceId?: string | null;
};
