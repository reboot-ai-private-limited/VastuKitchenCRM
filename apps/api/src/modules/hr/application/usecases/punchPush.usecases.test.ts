import { describe, expect, it } from 'vitest';
import type {
  AttendanceRepositoryPort,
  BiometricProviderPort,
  EmployeeBiometricRepositoryPort,
  ProviderPunch,
  PunchPush,
  PunchPushRepositoryPort,
  StaffDirectoryPort,
} from '../../domain/ports.js';
import { createBusinessClock } from '@/shared/time/businessClock.js';
import { PunchPushUseCases } from './punchPush.usecases.js';

const NOW = new Date('2026-12-07T10:00:00Z');
const IN = new Date('2026-12-04T04:00:00Z');
const OUT = new Date('2026-12-04T12:30:00Z');

function setup(theirs: ProviderPunch[], enabled = true, fail = false) {
  const calls: string[] = [];
  const saved: PunchPush[] = [];
  const provider = {
    configured: () => true,
    listPunches: async () => theirs,
    addPunch: async (p: { type: string }) => {
      if (fail) throw new Error('SalaryBox refused');
      calls.push(`add ${p.type}`);
    },
    movePunch: async (p: { type: string; time: string }) => void calls.push(`move ${p.type} ${p.time}`),
  } as unknown as BiometricProviderPort;
  const people = { find: async () => ({ providerStaffId: 'sb1' }) } as unknown as EmployeeBiometricRepositoryPort;
  const attendance = { find: async () => ({ inAt: IN, outAt: OUT }) } as unknown as AttendanceRepositoryPort;
  const pushes: PunchPushRepositoryPort = { save: async (p) => void saved.push(p), recent: async () => saved };
  const uc = new PunchPushUseCases(provider, people, attendance, pushes, {} as StaffDirectoryPort, { ...createBusinessClock('Asia/Kolkata'), now: () => NOW }, async () => enabled);
  return { uc, calls, saved };
}

const punch = (kind: 'IN' | 'OUT', at: Date): ProviderPunch => ({ providerStaffId: 'sb1', kind, at, time: at.toISOString() });

describe('sending a corrected day', () => {
  it('adds what is missing and moves what differs', async () => {
    const t = setup([punch('IN', new Date('2026-12-04T05:00:00Z'))]);
    await t.uc.push('u1', '2026-12-04');
    expect(t.calls).toEqual(['move IN 2026-12-04T05:00:00.000Z', 'add OUT']);
    expect(t.saved[0]?.status).toBe('SENT');
  });
  it('sends nothing when the service already agrees, so a retry is safe', async () => {
    const t = setup([punch('IN', IN), punch('OUT', OUT)]);
    await t.uc.push('u1', '2026-12-04');
    expect(t.calls).toEqual([]);
  });
  it('writes nothing while switched off or older than 60 days', async () => {
    const off = setup([], false);
    await off.uc.push('u1', '2026-12-04');
    const old = setup([]);
    await old.uc.push('u1', '2026-10-01');
    expect([...off.calls, ...old.calls]).toEqual([]);
    expect([off.saved[0]?.status, old.saved[0]?.status]).toEqual(['NOT_SENT', 'NOT_SENT']);
  });
  it('records a refusal instead of throwing', async () => {
    const t = setup([], true, true);
    await t.uc.push('u1', '2026-12-04');
    expect(t.saved[0]).toMatchObject({ status: 'FAILED', reason: 'SalaryBox refused' });
  });
});

describe('a day with extra punches', () => {
  it('moves the first in even when a later one already matches, and says what is left', async () => {
    const early = new Date('2026-12-04T03:00:00Z');
    const middle = new Date('2026-12-04T03:30:00Z');
    const t = setup([punch('IN', early), punch('IN', middle), punch('IN', IN), punch('OUT', OUT)]);
    await t.uc.push('u1', '2026-12-04');
    expect(t.calls).toEqual([`move IN ${early.toISOString()}`]);
    expect(t.saved[0]?.reason).toContain('earlier in-punch');
  });
});
