/** A one-time customer sign-in link. Holds only the HASH of its token. */
export interface CustomerInvite {
  id: string;
  userId: string;
  tokenHash: string;
  /** The number this link was made for; null on links made before there was more than one. */
  phone: string | null;
  expiresAt: Date;
  usedAt: Date | null;
}

export type NewCustomerInvite = Omit<CustomerInvite, 'id' | 'usedAt'>;
