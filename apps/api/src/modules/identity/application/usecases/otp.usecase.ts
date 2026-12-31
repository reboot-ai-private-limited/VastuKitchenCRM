import { randomInt, timingSafeEqual } from 'node:crypto';
import type { ClientKind } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { DeviceContext } from '../../domain/signIn.js';
import type { OtpRepositoryPort } from '../../domain/otp.repository.port.js';
import { OTP_MAX_ATTEMPTS } from '../../domain/otp.entity.js';
import type { OtpSenderPort } from '../../domain/otpSender.port.js';
import type { TokenGeneratorPort } from '../../domain/tokenGenerator.port.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import type { IssuedSession, SessionIssuer } from '../services/sessionIssuer.js';

export const OTP_TTL_MS = 5 * 60_000;
export const OTP_RESEND_COOLDOWN_MS = 30_000;
export { OTP_MAX_ATTEMPTS };
export const DEV_OTP_CODE = '123456';

const invalid = () =>
  new AppError({
    statusCode: 401,
    code: 'INVALID_OTP',
    message: 'That code is incorrect or has expired. Ask for a new one.',
  });

/** Only worker accounts get an explicit refusal. Other ineligible numbers stay silent. */
export class RequestOtpUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly otps: OtpRepositoryPort,
    private readonly sender: OtpSenderPort,
    private readonly tokens: TokenGeneratorPort,
    private readonly fixedCode: string | null = null,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(phone: string): Promise<void> {
    const user = await this.users.findByPhone(phone);
    // Staff without a password are biometric-only (cannot log in by OTP either).
    if (user?.role === 'WORKER') throw AppError.forbidden('Worker login unavailable');
    if (!user || !user.active || (user.role !== 'CUSTOMER' && !user.passwordHash)) return;

    const now = this.now();
    const last = await this.otps.latestForUser(user.id);
    if (last && now.getTime() - last.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) return;

    const code = this.fixedCode ?? String(randomInt(100_000, 1_000_000));
    await this.otps.replaceForUser({
      userId: user.id,
      phone,
      codeHash: this.tokens.hash(code),
      expiresAt: new Date(now.getTime() + OTP_TTL_MS),
    });
    // Send to the exact login phone requested (supports a customer's additional login numbers too).
    await this.sender.send(phone, code);
  }
}

/** Checks the code and signs the person in exactly like a password login. One error for every failure. */
export class VerifyOtpUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly otps: OtpRepositoryPort,
    private readonly tokens: TokenGeneratorPort,
    private readonly issuer: SessionIssuer,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    input: { phone: string; code: string },
    client: ClientKind,
    device: DeviceContext | null = null,
  ): Promise<IssuedSession> {
    const user = await this.users.findByPhone(input.phone);
    if (user?.role === 'WORKER') throw AppError.forbidden('Worker login unavailable');
    if (!user || !user.active || (user.role !== 'CUSTOMER' && !user.passwordHash)) {
      throw invalid();
    }

    const now = this.now();
    const challenge = await this.otps.findLive(user.id, now);
    if (!challenge || challenge.attempts >= OTP_MAX_ATTEMPTS) throw invalid();

    if (user.phoneChangedAt && challenge.createdAt <= user.phoneChangedAt) throw invalid();
    const given = Buffer.from(this.tokens.hash(input.code), 'hex');
    const stored = Buffer.from(challenge.codeHash, 'hex');
    const match =
      (challenge.phone === null || challenge.phone === input.phone) &&
      given.length === stored.length &&
      timingSafeEqual(given, stored);
    if (!match) {
      await this.otps.recordFailure(challenge.id);
      throw invalid();
    }
    // Atomic: two simultaneous correct submissions cannot both sign in.
    if (!(await this.otps.consume(challenge.id, now))) throw invalid();
    return this.issuer.issue(user, client, undefined, { phone: input.phone, method: 'OTP', device });
  }
}
