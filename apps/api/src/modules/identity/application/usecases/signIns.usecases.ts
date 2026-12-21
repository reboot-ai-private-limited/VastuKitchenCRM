import {
  INACTIVE_AFTER_DAYS,
  SIGN_IN_FILTERS,
  type AccessStatus,
  type ListSignInsQueryDto,
  type RoleName,
  type SignInFilter,
  type SignInKind,
  type SignInPageDto,
  type SignInRowDto,
  type UserAccessDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { SignInRecord, SignInRepositoryPort } from '../../domain/signIn.js';
import type { User } from '../../domain/user.entity.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';

/** Who may see whose sign-ins: Admin both, Office customers, HR staff (but not Admin accounts). */
function maySee(viewer: RoleName, subject: RoleName): boolean {
  if (viewer === 'ADMIN') return true;
  if (viewer === 'OFFICE') return subject === 'CUSTOMER';
  if (viewer === 'HR') return subject !== 'CUSTOMER' && subject !== 'ADMIN';
  return false;
}

function accessOf(user: User, all: SignInRecord[]): UserAccessDto {
  const phones = [user.phone, ...user.additionalPhones];
  // A number taken off the account keeps its history, but it is no longer shown.
  const records = all
    .filter((r) => r.userId === user.id && (r.phone === null || phones.includes(r.phone)))
    .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime());
  const web = records.some((r) => r.client === 'web');
  const app = records.some((r) => r.client === 'mobile');
  const canLogin = user.role === 'CUSTOMER' || user.passwordHash !== null;
  const status: AccessStatus =
    web && app ? 'BOTH' : app ? 'APP' : web ? 'WEB' : canLogin ? 'NEVER' : 'NO_LOGIN';
  return {
    userId: user.id,
    name: user.name,
    role: user.role,
    status,
    numbers: phones.map((phone, i) => {
      const own = records.filter((r) => r.phone === phone);
      return {
        phone,
        primary: i === 0,
        web: own.some((r) => r.client === 'web'),
        app: own.some((r) => r.client === 'mobile'),
        lastSeenAt: own[0]?.lastSeenAt.toISOString() ?? null,
      };
    }),
    devices: records.map((r) => ({
      id: r.id,
      phone: r.phone,
      client: r.client,
      method: r.method,
      platform: r.platform,
      osVersion: r.osVersion,
      deviceName: r.deviceName,
      browser: r.browser,
      appVersion: r.appVersion,
      firstSeenAt: r.firstSeenAt.toISOString(),
      lastSeenAt: r.lastSeenAt.toISOString(),
      signInCount: r.signInCount,
    })),
    lastSeenAt: records[0]?.lastSeenAt.toISOString() ?? null,
  };
}

export class GetUserAccessUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly signIns: SignInRepositoryPort,
  ) {}

  async execute(viewer: RoleName, userId: string): Promise<UserAccessDto> {
    const user = await this.users.findById(userId);
    if (!user || !maySee(viewer, user.role)) throw AppError.notFound('User not found.');
    return accessOf(user, await this.signIns.forUsers([userId]));
  }
}

export class ListSignInsUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly signIns: SignInRepositoryPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async people(kind: SignInKind): Promise<User[]> {
    if (kind === 'staff') return (await this.users.findStaff()).filter((u) => u.active);
    const { items } = await this.users.list({ role: 'CUSTOMER', active: true, page: 1, pageSize: 100_000 });
    return items;
  }

  async execute(viewer: RoleName, q: ListSignInsQueryDto): Promise<SignInPageDto> {
    const allowed =
      viewer === 'ADMIN' || (q.kind === 'customer' ? viewer === 'OFFICE' : viewer === 'HR');
    if (!allowed) throw AppError.forbidden();

    const search = q.search?.toLowerCase();
    const users = (await this.people(q.kind))
      .filter((u) => maySee(viewer, u.role))
      .filter(
        (u) =>
          !search ||
          u.name.toLowerCase().includes(search) ||
          [u.phone, ...u.additionalPhones].some((p) => p.includes(search)),
      );
    const records = new Map<string, SignInRecord[]>();
    for (const r of await this.signIns.forUsers(users.map((u) => u.id))) {
      const list = records.get(r.userId);
      if (list) list.push(r);
      else records.set(r.userId, [r]);
    }
    const all = users.map((u) => accessOf(u, records.get(u.id) ?? []));

    const cutoff = new Date(this.now().getTime() - INACTIVE_AFTER_DAYS * 86_400_000).toISOString();
    const matches: Record<SignInFilter, (a: UserAccessDto) => boolean> = {
      all: () => true,
      never: (a) => a.status === 'NEVER',
      web_only: (a) => a.status === 'WEB',
      app: (a) => a.status === 'APP' || a.status === 'BOTH',
      inactive: (a) => a.lastSeenAt !== null && a.lastSeenAt < cutoff,
    };
    const counts = Object.fromEntries(
      SIGN_IN_FILTERS.map((f) => [f, all.filter(matches[f]).length]),
    ) as Record<SignInFilter, number>;

    const found = all.filter(matches[q.filter]).sort((a, b) => a.name.localeCompare(b.name));
    const items: SignInRowDto[] = found
      .slice((q.page - 1) * q.pageSize, q.page * q.pageSize)
      .map(({ devices, ...row }) => ({ ...row, deviceCount: devices.length }));
    return {
      items,
      page: q.page,
      pageSize: q.pageSize,
      total: found.length,
      totalPages: Math.max(1, Math.ceil(found.length / q.pageSize)),
      counts,
    };
  }
}
