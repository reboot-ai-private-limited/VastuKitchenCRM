import type { PunchPushDto, WriteBackDto } from '@vastu/contracts';
import { addDays } from '@/shared/time/businessDate.js';
import type {
  AttendanceRepositoryPort,
  BiometricProviderPort,
  EmployeeBiometricRepositoryPort,
  PunchPush,
  PunchPushRepositoryPort,
  StaffDirectoryPort,
} from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';

/** The service accepts changes for the last 60 days only. */
const WINDOW_DAYS = 60;
const SAME_MS = 60_000;

/**
 * Sends the days HR corrects back to the biometric service, for linked people. Our own record is
 * already saved when this runs, so a failure is recorded for retry and never thrown at HR.
 */
export class PunchPushUseCases {
  constructor(
    private readonly provider: BiometricProviderPort,
    private readonly people: EmployeeBiometricRepositoryPort,
    private readonly attendance: AttendanceRepositoryPort,
    private readonly pushes: PunchPushRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly clock: BusinessClock,
    /** Off until switched on: a punch sent to the service cannot be removed there. */
    private readonly enabled: () => Promise<boolean>,
  ) {}

  async push(userId: string, date: string): Promise<void> {
    if (!this.provider.configured()) return;
    const providerStaffId = (await this.people.find(userId))?.providerStaffId;
    if (!providerStaffId) return;
    const save = (status: PunchPush['status'], reason: string | null) =>
      this.pushes.save({ userId, date, status, reason, at: this.clock.now() });

    if (!(await this.enabled())) return save('NOT_SENT', 'Sending to SalaryBox is switched off. A Super admin can turn it on in Settings.');
    if (date <= addDays(this.clock.dateOf(this.clock.now()), -WINDOW_DAYS))
      return save('NOT_SENT', 'SalaryBox only accepts changes for the last 60 days.');
    const record = await this.attendance.find(userId, date);
    if (!record) return save('NOT_SENT', 'The day was removed here. SalaryBox cannot remove punches, so change it there.');

    try {
      // Read first: it says what to move, and a retry never adds the same punch twice.
      const theirs = (await this.provider.listPunches(date, date))
        .filter((p) => p.providerStaffId === providerStaffId)
        .sort((a, b) => a.at.getTime() - b.at.getTime());
      // The service reads a day as its first in and last out, so those are what must agree.
      const warnings: string[] = [];
      const send = async (type: 'IN' | 'OUT', at: Date) => {
        const same = theirs.filter((p) => p.kind === type);
        const current = type === 'IN' ? same[0] : same.at(-1);
        if (current && Math.abs(current.at.getTime() - at.getTime()) < SAME_MS) return;
        if (current?.time) await this.provider.movePunch({ providerStaffId, date, type, time: current.time, at });
        else await this.provider.addPunch({ providerStaffId, date, type, at });
        const outside = same.some(
          (p) => p !== current && (type === 'IN' ? at.getTime() - p.at.getTime() : p.at.getTime() - at.getTime()) >= SAME_MS,
        );
        if (outside)
          warnings.push(`SalaryBox also has ${type === 'IN' ? 'an earlier in' : 'a later out'}-punch; check the day there.`);
      };
      await send('IN', record.inAt);
      if (record.outAt) await send('OUT', record.outAt);
      else if (theirs.some((p) => p.kind === 'OUT'))
        warnings.push('SalaryBox still has an out-punch; it cannot be removed from here.');
      await save('SENT', warnings.join(' ') || null);
    } catch (cause) {
      await save('FAILED', cause instanceof Error ? cause.message : 'Something went wrong.');
    }
  }

  /** What will happen to a correction for this person, to say so before it is made. */
  async preview(userId: string): Promise<WriteBackDto> {
    const linked = this.provider.configured() && !!(await this.people.find(userId))?.providerStaffId;
    return { linked, sending: await this.enabled() };
  }

  async recent(): Promise<PunchPushDto[]> {
    const rows = await this.pushes.recent(50);
    const names = new Map((await this.staff.all()).map((s) => [s.id, s.name]));
    return rows.map((r) => ({ ...r, userName: names.get(r.userId) ?? null, at: r.at.toISOString() }));
  }
}
