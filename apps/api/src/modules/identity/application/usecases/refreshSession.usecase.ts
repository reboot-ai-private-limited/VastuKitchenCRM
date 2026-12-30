import type { ClientKind } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { logger } from '@/shared/logging/logger.js';
import type { DeviceContext } from '../../domain/signIn.js';
import type { Session } from '../../domain/session.entity.js';
import type { SessionRepositoryPort } from '../../domain/session.repository.port.js';
import type { TokenGeneratorPort } from '../../domain/tokenGenerator.port.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import type { IssuedSession, SessionIssuer } from '../services/sessionIssuer.js';

type RefreshRejection = 'unknown_token' | 'expired' | 'replay_revoked' | 'inactive_user';

const invalid = () =>
  new AppError({
    statusCode: 401,
    code: 'TOKEN_INVALID',
    message: 'Your session has expired. Please sign in again.',
  });

/**
 * Rotates the refresh token: the presented one is spent and a new one issued. Presenting a token
 * that was ALREADY spent means it leaked (or a device replayed it), so that login's whole chain
 * (its family) is revoked: that device signs in again, the user's other devices are untouched.
 *
 * Grace window: a token spent by a refresh may be presented ONCE more within `graceMs` (a lost
 * response, a second tab). That replay gets a fresh session and revokes nothing; any further
 * replay, or one after the window, is treated as theft. Raw tokens are never stored, so the
 * replay cannot be handed "the same successor"; it gets a new one.
 */
export class RefreshSessionUseCase {
  constructor(
    private readonly sessions: SessionRepositoryPort,
    private readonly users: UserRepositoryPort,
    private readonly tokens: TokenGeneratorPort,
    private readonly issuer: SessionIssuer,
    private readonly graceMs: number = 0,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    refreshToken: string,
    client: ClientKind,
    device: DeviceContext | null = null,
  ): Promise<IssuedSession> {
    const hash = this.tokens.hash(refreshToken);
    const session = await this.sessions.findByTokenHash(hash);
    if (!session) return this.reject('unknown_token', client);

    let consumed: Session | null;
    if (session.revokedAt) {
      // Only a token spent by rotation (not logout / revoke-all) is eligible, once, inside the window.
      const replay =
        this.graceMs > 0 && session.rotatedAt
          ? await this.sessions.claimGrace(hash, this.now(), this.graceMs)
          : null;
      if (!replay) {
        await this.sessions.revokeFamily(session.userId, session.family ?? session.id);
        return this.reject('replay_revoked', client, session);
      }
      consumed = replay;
    } else {
      if (session.expiresAt <= this.now()) return this.reject('expired', client, session);
      // Atomic: of two concurrent refreshes with the same token, only one gets the session back.
      consumed = await this.sessions.consume(hash, this.now());
      if (!consumed) {
        const replay =
          this.graceMs > 0 ? await this.sessions.claimGrace(hash, this.now(), this.graceMs) : null;
        if (!replay) return this.reject('replay_revoked', client, session);
        consumed = replay;
      }
    }

    const user = await this.users.findById(consumed.userId);
    if (!user || user.role === 'WORKER' || !user.active) {
      await this.sessions.revokeAllForUser(consumed.userId);
      return this.reject('inactive_user', client, consumed);
    }
    if (user.phoneChangedAt && (!consumed.createdAt || consumed.createdAt <= user.phoneChangedAt ||
      (consumed.phone && consumed.phone !== user.phone))) throw invalid();
    // Staff have one number; a customer's older session does not say which of theirs it was.
    const onlyNumber = user.additionalPhones.length === 0 ? user.phone : null;
    return this.issuer.issue(user, client, consumed.family ?? consumed.id, {
      phone: consumed.phone ?? onlyNumber,
      method: null,
      device: device && { ...device, deviceId: device.deviceId ?? consumed.deviceId },
    }, consumed.createdAt?.getTime() ?? 0);
  }

  /** Always throws; says why in the log (never the token) so a surprise sign-out can be explained. */
  private reject(reason: RefreshRejection, client: ClientKind, session?: Session): never {
    logger.warn(
      { reason, client, userId: session?.userId, sessionId: session?.id },
      'refresh rejected',
    );
    throw invalid();
  }
}
