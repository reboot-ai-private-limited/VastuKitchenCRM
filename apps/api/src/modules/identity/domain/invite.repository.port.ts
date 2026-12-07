import type { CustomerInvite, NewCustomerInvite } from './invite.entity.js';

export interface InviteRepositoryPort {
  create(invite: NewCustomerInvite): Promise<CustomerInvite>;
  /** Marks the invite used if it is live, atomically. Null when unknown, used or expired. */
  consume(tokenHash: string, now: Date): Promise<CustomerInvite | null>;
  /** Voids unused links made for one of these numbers: a new link replaces only that person's. */
  revokeFor(userId: string, phones: Array<string | null>): Promise<void>;
}
