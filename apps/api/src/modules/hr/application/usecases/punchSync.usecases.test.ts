import { describe, expect, it } from 'vitest';
import { AppError } from '@/shared/errors/AppError.js';
import { createBusinessClock } from '@/shared/time/businessClock.js';
import { FakeAttendance } from '../testing/fakes.js';
import type {
  BiometricProviderPort,
  EmployeeBiometric,
  EmployeeBiometricRepositoryPort,
  HrAuditPort,
  ProviderPunch,
  PunchSyncLog,
  PunchSyncLogRepositoryPort,
  RemovedDayRepositoryPort,
} from '../../domain/ports.js';
import { PunchSyncUseCases } from './punchSync.usecases.js';

const clock = { ...createBusinessClock('Asia/Kolkata'), now: () => new Date('2026-12-04T10:00:00Z') };
const audit: HrAuditPort = { async record() {}, async list() { return []; } };
const at = (iso: string) => new Date(iso);

function setup(punches: ProviderPunch[], lockedMonths: string[] = [], removed: RemovedDayRepositoryPort | null = null) {
  const people: EmployeeBiometricRepositoryPort = {
    async find() { return null; },
    async all(): Promise<EmployeeBiometric[]> {
      return [{ userId: 'u1', locationId: null, providerStaffId: 'sb1', biometricId: '7', deviceId: null, enrolledAt: null }];
    },
    async save() {},
  };
  const logs: PunchSyncLogRepositoryPort & { saved: PunchSyncLog[] } = {
    saved: [],
    async latest() { return this.saved.at(-1) ?? null; },
    async save(l) { this.saved.push(l); },
  };
  const provider = { name: 'SALARYBOX', configured: () => true, listPunches: async () => punches, listStaff: async () => [] } as unknown as BiometricProviderPort;
  const attendance = new FakeAttendance();
  const uc = new PunchSyncUseCases(provider, people, attendance, { isLocked: async (m) => lockedMonths.includes(m) }, logs, audit, clock, removed);
  return { uc, attendance, logs };
}

// 09:30 IST = 04:00Z, 18:00 IST = 12:30Z
const IN = at('2026-12-03T04:00:00Z');
const OUT = at('2026-12-03T12:30:00Z');

describe('punch import', () => {
  it('writes a day as the first in and the last out, and is repeatable', async () => {
    const t = setup([
      { providerStaffId: 'sb1', at: OUT, kind: 'OUT' },
      { providerStaffId: 'sb1', at: IN, kind: 'IN' },
      { providerStaffId: 'sb1', at: at('2026-12-03T04:05:00Z'), kind: 'IN' },
    ]);
    const r = await t.uc.sync('a', { from: '2026-12-01', to: '2026-12-04' });
    expect(r.imported).toBe(1);
    const row = t.attendance.rows[0]!;
    expect(row).toMatchObject({ userId: 'u1', date: '2026-12-03', method: 'BIOMETRIC' });
    expect(row.inAt).toEqual(IN);
    expect(row.outAt).toEqual(OUT);
    await t.uc.sync('a', { from: '2026-12-01', to: '2026-12-04' });
    expect(t.attendance.rows).toHaveLength(1);
  });
  it('a lone in-punch leaves the day with no out, never an absence', async () => {
    const t = setup([{ providerStaffId: 'sb1', at: IN, kind: 'IN' }]);
    await t.uc.sync('a', { from: '2026-12-03', to: '2026-12-03' });
    expect(t.attendance.rows[0]!.outAt).toBeNull();
  });
  it('leaves corrected days and locked months alone', async () => {
    const t = setup([
      { providerStaffId: 'sb1', at: IN, kind: 'IN' },
      { providerStaffId: 'sb1', at: OUT, kind: 'OUT' },
    ]);
    await t.attendance.setDay({ userId: 'u1', date: '2026-12-03', inAt: at('2026-12-03T05:00:00Z'), outAt: null, method: 'MANUAL', byId: 'hr', note: null, at: IN });
    const r = await t.uc.sync('a', { from: '2026-12-03', to: '2026-12-03' });
    expect(r).toMatchObject({ imported: 0, skippedCorrected: 1 });
    const locked = setup([{ providerStaffId: 'sb1', at: IN, kind: 'IN' }], ['2026-12']);
    expect((await locked.uc.sync('a', { from: '2026-12-03', to: '2026-12-03' })).skippedLocked).toBe(1);
    expect(locked.attendance.rows).toHaveLength(0);
  });
  it('reports punches from people not linked here', async () => {
    const t = setup([{ providerStaffId: 'stranger', at: IN, kind: 'IN' }, { providerStaffId: 'stranger', at: OUT, kind: 'OUT' }]);
    const r = await t.uc.sync('a', { from: '2026-12-03', to: '2026-12-03' });
    expect(r.unmapped).toEqual([{ providerStaffId: 'stranger', name: null, punches: 2 }]);
    expect((await t.uc.last())?.unmapped).toHaveLength(1);
  });
  it('refuses a backwards or oversized range', async () => {
    const t = setup([]);
    await expect(t.uc.sync('a', { from: '2026-12-04', to: '2026-12-01' })).rejects.toBeInstanceOf(AppError);
    await expect(t.uc.sync('a', { from: '2026-01-01', to: '2026-12-01' })).rejects.toBeInstanceOf(AppError);
  });
});

describe('importing one person after linking', () => {
  it('takes only their punches and leaves the last summary alone', async () => {
    const t = setup([
      { providerStaffId: 'sb1', at: IN, kind: 'IN' },
      { providerStaffId: 'someone-else', at: IN, kind: 'IN' },
    ]);
    expect(await t.uc.importFor('a', 'u1')).toBe(1);
    expect(t.logs.saved).toHaveLength(0);
  });
});

describe('HR days and the import', () => {
  const day = { userId: 'u1', date: '2026-12-03' };
  const both: ProviderPunch[] = [
    { providerStaffId: 'sb1', at: IN, kind: 'IN' },
    { providerStaffId: 'sb1', at: OUT, kind: 'OUT' },
  ];
  const hrIn = at('2026-12-03T05:00:00Z');
  const range = { from: '2026-12-01', to: '2026-12-04' };

  it('fills the out of a day HR gave only the in, keeping the in', async () => {
    const t = setup(both);
    await t.attendance.setDay({ ...day, inAt: hrIn, outAt: null, method: 'BIOMETRIC_SIM', byId: 'hr', note: null, at: IN });
    t.attendance.rows[0]!.correctedById = 'hr';
    await t.uc.sync('a', range);
    expect(t.attendance.rows[0]).toMatchObject({ inAt: hrIn, outAt: OUT });
  });
  it('an untouched imported day follows the service, earlier times too', async () => {
    const t = setup(both);
    await t.attendance.checkIn({ ...day, inAt: hrIn, outAt: null, method: 'BIOMETRIC', inLocation: null, outLocation: null });
    await t.attendance.checkOut('u1', day.date, at('2026-12-03T13:00:00Z'), null);
    await t.uc.sync('a', range);
    expect(t.attendance.rows[0]).toMatchObject({ inAt: IN, outAt: OUT });
  });
  it('does not bring back a day HR removed', async () => {
    const t = setup(both, [], { add: async () => {}, clear: async () => {}, has: async () => true });
    const r = await t.uc.sync('a', range);
    expect(r).toMatchObject({ imported: 0, skippedCorrected: 1 });
    expect(t.attendance.rows).toHaveLength(0);
  });
});
