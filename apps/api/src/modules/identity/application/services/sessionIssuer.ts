import { AppError } from '@/shared/errors/AppError.js';
import type { ClientKind } from '@vastu/contracts';
import type { AccessTokenSignerPort } from '../../domain/accessTokenSigner.port.js';
import { logger } from '@/shared/logging/logger.js';
import type { DeviceContext, SignInMethod, SignInRepositoryPort } from '../../domain/signIn.js';
import type { SessionRepositoryPort } from '../../domain/session.repository.port.js';
import type { TokenGeneratorPort } from '../../domain/tokenGenerator.port.js';
import type { User } from '../../domain/user.entity.js';

export interface IssuedSession {
  accessToken: string;
  /** Always returned here; the interface layer decides whether it travels as a cookie or a body. */
  refreshToken: string;
  expiresIn: number;
  /** When the refresh token (and so the cookie) stops being valid. */
  refreshExpiresAt: Date;
  user: User;
}

export interface SessionLifetimes {
  staffDays: number;
  customerDays: number;
}

/** Where a sign-in (or a refresh, when `method` is null) came from. */
export interface SignInContext {
  phone: string | null;
  method: SignInMethod | null;
  device: DeviceContext | null;
}

/** Creates a session row + the token pair. Shared by login, refresh and invite redemption. */
export class SessionIssuer {
  constructor(
    private readonly sessions: SessionRepositoryPort,
    private readonly signer: AccessTokenSignerPort,
    private readonly tokens: TokenGeneratorPort,
    private readonly lifetimes: SessionLifetimes,
    private readonly now: () => Date = () => new Date(),
    private readonly signIns: SignInRepositoryPort | null = null,
    private readonly accessAllowed?: (id: string, issuedAt?: number) => Promise<boolean>,
    private readonly currentStaffPhone?: (user: User) => Promise<boolean>,
  ) {}

  /** `family` continues an existing login (a refresh); omitted, a fresh login starts its own. */
  async issue(
    user: User,
    client: ClientKind,
    family?: string,
    context: SignInContext = { phone: null, method: null, device: null },
    refreshedFrom?: number,
  ): Promise<IssuedSession> {
    if (user.role === 'WORKER') throw AppError.unauthenticated();
    if (user.role !== 'CUSTOMER' && this.accessAllowed && !(await this.accessAllowed(user.id, refreshedFrom))) {
      throw AppError.unauthenticated();
    }
    const { token, hash } = this.tokens.generate();
    const days = user.role === 'CUSTOMER' ? this.lifetimes.customerDays : this.lifetimes.staffDays;
    const refreshExpiresAt = new Date(this.now().getTime() + days * 86_400_000);

    await this.sessions.create({
      userId: user.id,
      tokenHash: hash,
      client,
      phone: context.phone,
      deviceId: context.device?.deviceId ?? null,
      family: family ?? this.tokens.generate().hash,
      expiresAt: refreshExpiresAt,
    });
    // The phone can change while a password, OTP or refresh is being verified.
    // Sign before checking so a later change also invalidates this access token.
    const access = this.signer.sign(user.id, user.role, user.isLead);
    if (user.role !== 'CUSTOMER' && this.currentStaffPhone && !(await this.currentStaffPhone(user))) {
      await this.sessions.revokeByTokenHash(hash);
      throw AppError.unauthenticated();
    }
    // Tracking must never stop someone signing in.
    try {
      await this.signIns?.record({ userId: user.id, client, ...context, at: this.now() });
    } catch (err) {
      logger.warn({ err, userId: user.id }, 'sign-in not recorded');
    }
    return {
      accessToken: access.token,
      refreshToken: token,
      expiresIn: access.expiresIn,
      refreshExpiresAt,
      user,
    };
  }
}
