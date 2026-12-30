import { createHash, randomBytes } from 'node:crypto';
import type { RoleName } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { CustomerInvite, NewCustomerInvite } from '../../domain/invite.entity.js';
import type { InviteRepositoryPort } from '../../domain/invite.repository.port.js';
import type { NewOtpChallenge, OtpChallenge } from '../../domain/otp.entity.js';
import type { OtpRepositoryPort } from '../../domain/otp.repository.port.js';
import type { OtpSenderPort } from '../../domain/otpSender.port.js';
import type { PasswordHasherPort } from '../../domain/passwordHasher.port.js';
import type { NewSession, Session } from '../../domain/session.entity.js';
import type { SessionRepositoryPort } from '../../domain/session.repository.port.js';
import type { TokenGeneratorPort } from '../../domain/tokenGenerator.port.js';
import type { NewUser, User, UserListFilter } from '../../domain/user.entity.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import type { AccessTokenSignerPort } from '../../domain/accessTokenSigner.port.js';
import type { SignInRecord, SignInRepositoryPort, SignInSighting } from '../../domain/signIn.js';
import { SessionIssuer } from '../services/sessionIssuer.js';

/** In-memory ports for use-case tests. They honour the same contracts as the Mongo adapters. */

export class FakeUsers implements UserRepositoryPort {
  rows: User[] = [];
  private seq = 0;
  async findById(id: string) {
    return this.rows.find((u) => u.id === id) ?? null;
  }
  async findByPhone(phone: string) {
    return this.rows.find((u) => u.phone === phone || u.additionalPhones.includes(phone)) ?? null;
  }
  async findByIds(ids: string[]) {
    return this.rows.filter((u) => ids.includes(u.id));
  }
  async create(user: NewUser) {
    if (this.rows.some((u) => u.phone === user.phone || u.additionalPhones.includes(user.phone)))
      throw AppError.conflict('dup');
    const created: User = {
      ...user,
      isLead: user.isLead ?? false,
      employmentType: user.employmentType ?? 'SALARIED',
      payBasis: user.payBasis ?? null,
      dailyRate: user.dailyRate ?? 0,
      weeklyOff: user.weeklyOff ?? null,
      onboarding: user.onboarding ?? null,
      additionalPhones: user.additionalPhones ?? [],
      id: `u${++this.seq}`,
      createdAt: new Date(),
    };
    this.rows.push(created);
    return created;
  }
  async update(id: string, patch: Partial<User>) {
    const user = this.rows.find((u) => u.id === id);
    if (!user) return null;
    Object.assign(user, patch);
    return user;
  }
  async setDetailsOpen(id: string, open: boolean, _byId: string) {
    const user = await this.findById(id);
    if (!user || user.onboarding || !!user.detailsOpen === open) return null;
    return this.update(id, { detailsOpen: open });
  }
  phoneHistory: { before: string; after: string | null; byId: string; at: Date }[] = [];
  async changeEmployeePhone(target: User, phone: string | null, byId: string, at: Date) {
    const row = await this.findById(target.id);
    if (!row || row.phone !== target.phone || row.role !== target.role || row.onboarding) return false;
    this.phoneHistory.push({ before: row.phone, after: phone, byId, at });
    row.phone = phone ?? '';
    row.phoneChangedAt = at;
    return true;
  }
  async updatePhone(id: string, phone: string) {
    const user = this.rows.find((u) => u.id === id);
    if (!user) return null;
    user.phone = phone;
    return user;
  }
  async list(f: UserListFilter) {
    const items = this.rows.filter((u) => (u.onboarding === 'DRAFT') === !!f.drafts);
    return { items, total: items.length };
  }
  async findActiveIdsByRole(role: RoleName) {
    return this.rows.filter((u) => u.role === role && u.active).map((u) => u.id);
  }
  async findStaff() {
    return this.rows.filter((u) => u.role !== 'CUSTOMER' && u.onboarding !== 'DRAFT');
  }
  async findDrafts() {
    return this.rows.filter((u) => u.onboarding === 'DRAFT');
  }
  async remove(id: string) {
    const i = this.rows.findIndex((u) => u.id === id);
    if (i < 0) return false;
    this.rows.splice(i, 1);
    return true;
  }
  async hasActiveAdmin() {
    return this.rows.some((u) => u.role === 'ADMIN' && u.active);
  }
  async hasActiveSuperAdmin() {
    return this.rows.some((u) => u.role === 'ADMIN' && u.active && u.isLead);
  }
}

export class FakeSessions implements SessionRepositoryPort {
  rows: Session[] = [];
  private seq = 0;
  async create(s: NewSession) {
    const created: Session = {
      ...s,
      phone: s.phone ?? null,
      deviceId: s.deviceId ?? null,
      id: `s${++this.seq}`,
      revokedAt: null,
      rotatedAt: null,
      graceUsedAt: null,
    };
    this.rows.push(created);
    return created;
  }
  async findByTokenHash(h: string) {
    return this.rows.find((s) => s.tokenHash === h) ?? null;
  }
  async consume(h: string, now: Date) {
    const s = this.rows.find((x) => x.tokenHash === h && !x.revokedAt && x.expiresAt > now);
    if (!s) return null;
    s.revokedAt = now;
    s.rotatedAt = now;
    return s;
  }
  async claimGrace(h: string, now: Date, windowMs: number) {
    const s = this.rows.find(
      (x) =>
        x.tokenHash === h &&
        x.rotatedAt &&
        x.rotatedAt.getTime() >= now.getTime() - windowMs &&
        !x.graceUsedAt &&
        x.expiresAt > now,
    );
    if (!s) return null;
    s.graceUsedAt = now;
    return s;
  }
  async revokeByTokenHash(h: string) {
    const s = this.rows.find((x) => x.tokenHash === h);
    if (s && !s.revokedAt) s.revokedAt = new Date();
  }
  async revokeFamily(userId: string, family: string) {
    for (const s of this.rows)
      if (s.userId === userId && s.family === family && !s.revokedAt) s.revokedAt = new Date();
  }
  async revokeAllForUser(userId: string) {
    for (const s of this.rows) if (s.userId === userId && !s.revokedAt) s.revokedAt = new Date();
  }
  async revokeByPhone(userId: string, phone: string) {
    for (const s of this.rows)
      if (s.userId === userId && (s.phone === phone || s.phone === null) && !s.revokedAt)
        s.revokedAt = new Date();
  }
}

export class FakeInvites implements InviteRepositoryPort {
  rows: CustomerInvite[] = [];
  async create(i: NewCustomerInvite) {
    const created: CustomerInvite = { ...i, id: `i${this.rows.length + 1}`, usedAt: null };
    this.rows.push(created);
    return created;
  }
  async consume(h: string, now: Date) {
    const i = this.rows.find((x) => x.tokenHash === h && !x.usedAt && x.expiresAt > now);
    if (!i) return null;
    i.usedAt = now;
    return i;
  }
  async revokeFor(userId: string, phones: Array<string | null>) {
    for (const i of this.rows)
      if (i.userId === userId && !i.usedAt && phones.includes(i.phone)) i.usedAt = new Date();
  }
}

/** Not bcrypt: a reversible stand-in so tests stay fast. */
export class FakeHasher implements PasswordHasherPort {
  async hash(p: string) {
    return `h:${p}`;
  }
  async verify(p: string, hash: string | null) {
    return hash !== null && hash === `h:${p}`;
  }
}

export class FakeTokens implements TokenGeneratorPort {
  generate() {
    const token = randomBytes(8).toString('hex');
    return { token, hash: this.hash(token) };
  }
  hash(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }
}

export const fakeSigner: AccessTokenSignerPort = {
  sign: (userId, role, _isLead) => ({ token: `access:${userId}:${role}`, expiresIn: 900 }),
};

export function makeIssuer(
  sessions: SessionRepositoryPort,
  tokens: TokenGeneratorPort,
  now?: () => Date,
  signIns: SignInRepositoryPort | null = null,
) {
  return new SessionIssuer(sessions, fakeSigner, tokens, { staffDays: 30, customerDays: 90 }, now, signIns);
}

export async function addUser(users: FakeUsers, over: Partial<NewUser> = {}) {
  return users.create({
    name: 'Test',
    phone: '9876543210',
    role: 'SALES',
    attendanceType: 'BIOMETRIC',
    fixedSalary: 1000,
    passwordHash: 'h:secret-pass',
    active: true,
    ...over,
  });
}

export class FakeOtps implements OtpRepositoryPort {
  rows: OtpChallenge[] = [];
  private seq = 0;
  constructor(private readonly clock: () => Date = () => new Date()) {}
  async replaceForUser(c: NewOtpChallenge) {
    for (const r of this.rows) if (r.userId === c.userId && !r.usedAt) r.usedAt = this.clock();
    const row: OtpChallenge = {
      ...c,
      id: `o${++this.seq}`,
      attempts: 0,
      usedAt: null,
      createdAt: this.clock(),
    };
    this.rows.push(row);
    return row;
  }
  async latestForUser(userId: string) {
    return [...this.rows].reverse().find((r) => r.userId === userId) ?? null;
  }
  async findLive(userId: string, now: Date) {
    return (
      [...this.rows].reverse().find((r) => r.userId === userId && !r.usedAt && r.expiresAt > now) ??
      null
    );
  }
  async recordFailure(id: string) {
    const r = this.rows.find((x) => x.id === id);
    if (!r) return Number.MAX_SAFE_INTEGER;
    return ++r.attempts;
  }
  async consume(id: string, now: Date) {
    const r = this.rows.find((x) => x.id === id);
    if (!r || r.usedAt || r.expiresAt <= now) return false;
    r.usedAt = now;
    return true;
  }
}

export class FakeOtpSender implements OtpSenderPort {
  sent: Array<{ phone: string; code: string }> = [];
  async send(phone: string, code: string) {
    this.sent.push({ phone, code });
  }
}

export class FakeSignIns implements SignInRepositoryPort {
  rows: SignInRecord[] = [];
  async record({ device, method, at, ...key }: SignInSighting) {
    const deviceId = device?.deviceId ?? `unknown-${key.client}`;
    let row = this.rows.find(
      (r) => r.userId === key.userId && r.phone === key.phone && r.deviceId === deviceId,
    );
    if (!row) {
      row = {
        ...key,
        id: `d${this.rows.length + 1}`,
        deviceId,
        method: null,
        deviceName: device?.deviceName ?? null,
        platform: device?.platform ?? null,
        osVersion: device?.osVersion ?? null,
        browser: device?.browser ?? null,
        appVersion: device?.appVersion ?? null,
        firstSeenAt: at,
        lastSeenAt: at,
        signInCount: 0,
      };
      this.rows.push(row);
    }
    row.lastSeenAt = at;
    if (method) {
      row.method = method;
      row.signInCount += 1;
    }
  }
  async forUsers(userIds: string[]) {
    return this.rows.filter((r) => userIds.includes(r.userId));
  }
  async removeForUser(userId: string) {
    this.rows = this.rows.filter((r) => r.userId !== userId);
  }
}
