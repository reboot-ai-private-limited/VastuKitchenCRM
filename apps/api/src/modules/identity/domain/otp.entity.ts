export const OTP_MAX_ATTEMPTS = 5;

export interface OtpChallenge {
  id: string;
  userId: string;
  /** The number it was sent to; null on codes issued before it was kept. */
  phone: string | null;
  codeHash: string;
  expiresAt: Date;
  /** Wrong guesses so far. */
  attempts: number;
  usedAt: Date | null;
  createdAt: Date;
}

export type NewOtpChallenge = Pick<OtpChallenge, 'userId' | 'phone' | 'codeHash' | 'expiresAt'>;
