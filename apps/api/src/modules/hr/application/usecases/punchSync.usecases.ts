import type { PunchSyncDto, SyncPunchesBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { addDays } from '@/shared/time/businessDate.js';
import type {
  AttendanceRepositoryPort,
  BiometricProviderPort,
  EmployeeBiometricRepositoryPort,
  HrAuditPort,
  PayrollLockPort,
  ProviderPunch,
  PunchSyncLog,
  PunchSyncLogRepositoryPort,
  RemovedDayRepositoryPort,
} from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';

const MAX_DAYS = 92;

/**
 * Brings punches from the biometric service into attendance. A day is the first in and the last
 * out. It never overwrites a day HR corrected or a locked payroll month, and a missing out-punch
 * is left as "missing out" for HR to review, never turned into an absence.
 */
export class PunchSyncUseCases {
  constructor(
    private readonly provider: BiometricProviderPort,
    private readonly people: EmployeeBiometricRepositoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly lock: PayrollLockPort,
    private readonly logs: PunchSyncLogRepositoryPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
    private readonly removed: RemovedDayRepositoryPort | null = null,
  ) {}

  private toDto(l: PunchSyncLog): PunchSyncDto {
    return { ...l, at: l.at.toISOString() };
  }

  async last(): Promise<PunchSyncDto | null> {
    const l = await this.logs.latest();
    return l ? this.toDto(l) : null;
  }

  /** After linking someone: their punches as far back as the service lets days be changed. */
  async importFor(actorId: string, userId: string): Promise<number> {
    const to = this.clock.dateOf(this.clock.now());
    return (await this.sync(actorId, { from: addDays(to, -59), to }, userId)).imported;
  }

  /** `from`..`to` default to the last week. `onlyUserId` imports one person and keeps the last summary. */
  async sync(actorId: string | null, range: SyncPunchesBodyDto = {}, onlyUserId?: string): Promise<PunchSyncDto> {
    const to = range.to ?? this.clock.dateOf(this.clock.now());
    const from = range.from ?? addDays(to, -6);
    if (from > to) throw AppError.badRequest('The start date must not be after the end date.');
    if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 >= MAX_DAYS)
      throw AppError.badRequest(`Pick at most ${MAX_DAYS} days.`);

    const punches = await this.provider.listPunches(from, to);
    const userOf = new Map((await this.people.all()).filter((p) => p.providerStaffId).map((p) => [p.providerStaffId!, p.userId]));

    const byDay = new Map<string, { userId: string; date: string; punches: ProviderPunch[] }>();
    const unmapped = new Map<string, number>();
    for (const p of punches) {
      const userId = userOf.get(p.providerStaffId);
      if (onlyUserId && userId !== onlyUserId) continue;
      if (!userId) {
        unmapped.set(p.providerStaffId, (unmapped.get(p.providerStaffId) ?? 0) + 1);
        continue;
      }
      const date = this.clock.dateOf(p.at);
      const key = `${userId}|${date}`;
      const day = byDay.get(key) ?? { userId, date, punches: [] };
      day.punches.push(p);
      byDay.set(key, day);
    }

    let imported = 0;
    let skippedCorrected = 0;
    let skippedLocked = 0;
    const locked = new Map<string, boolean>();
    for (const day of byDay.values()) {
      const month = day.date.slice(0, 7);
      const key = `${day.userId}|${month}`;
      if (!locked.has(key)) locked.set(key, await this.lock.isLocked(month, day.userId));
      if (locked.get(key)) {
        skippedLocked++;
        continue;
      }
      const existing = await this.attendance.find(day.userId, day.date);
      // HR's entry wins for what HR entered; a day HR removed stays removed.
      const hrOwns = !!existing && (!!existing.correctedById || existing.method === 'MANUAL');
      const awaitingOut = !!existing?.correctedById && !existing.outAt;
      if ((hrOwns && !awaitingOut) || (!existing && (await this.removed?.has(day.userId, day.date)))) {
        skippedCorrected++;
        continue;
      }
      const times = day.punches.map((p) => p.at.getTime()).sort((a, b) => a - b);
      const ins = day.punches.filter((p) => p.kind === 'IN').map((p) => p.at.getTime());
      const outs = day.punches.filter((p) => p.kind === 'OUT').map((p) => p.at.getTime());
      const inAt = new Date(ins.length ? Math.min(...ins) : times[0]!);
      const lastOut = outs.length ? Math.max(...outs) : times.length > 1 ? times.at(-1)! : null;
      const outAt = lastOut !== null && lastOut > inAt.getTime() ? new Date(lastOut) : null;

      if (existing && awaitingOut) {
        // HR gave the in-time only: take the out when it is punched, and nothing else.
        const later = lastOut !== null && lastOut > existing.inAt.getTime() ? new Date(lastOut) : null;
        if (!later) {
          skippedCorrected++;
          continue;
        }
        await this.attendance.checkOut(day.userId, day.date, later, null);
      } else if (existing?.method === 'BIOMETRIC') {
        // Nobody here touched it, so it follows the service, earlier times included.
        if (existing.inAt.getTime() !== inAt.getTime() || existing.outAt?.getTime() !== outAt?.getTime())
          await this.attendance.mirror(day.userId, day.date, inAt, outAt);
      } else {
        if (!existing) {
          await this.attendance.checkIn({ userId: day.userId, date: day.date, inAt, outAt: null, method: 'BIOMETRIC', inLocation: null, outLocation: null });
        }
        if (outAt && (!existing?.outAt || outAt > existing.outAt)) await this.attendance.checkOut(day.userId, day.date, outAt, null);
      }
      imported++;
    }

    // Names make the unlinked list readable; the import does not depend on them.
    const names = new Map(
      unmapped.size
        ? (await this.provider.listStaff().catch(() => [])).map((s) => [s.providerStaffId, s.name])
        : [],
    );
    const log: PunchSyncLog = {
      at: this.clock.now(),
      from,
      to,
      imported,
      skippedCorrected,
      skippedLocked,
      unmapped: [...unmapped].map(([providerStaffId, n]) => ({ providerStaffId, name: names.get(providerStaffId) ?? null, punches: n })),
    };
    if (!onlyUserId) await this.logs.save(log);
    await this.audit.record({ at: log.at, actorId, entity: 'punchSync', entityId: `${from}..${to}`, action: 'SYNCED', before: null, after: { imported, skippedCorrected, skippedLocked, unmapped: log.unmapped.length }, note: null });
    return this.toDto(log);
  }
}
