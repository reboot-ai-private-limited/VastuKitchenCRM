import { describe, expect, it } from 'vitest';
import type { PayrollLockPort } from '../../domain/ports.js';
import { ID, world } from '../testing/fakes.js';
import { DeleteDayUseCase, SetDayUseCase } from './attendance.usecases.js';
import { HolidayUseCases } from './dayLedger.usecases.js';

const lock: PayrollLockPort = { isLocked: async (m) => m === '2026-10' };

describe('a finalized payroll month is locked', () => {
  it('its days cannot be set or removed; other months can', async () => {
    const w = world('2026-11-11T06:00:00Z');
    const setDay = new SetDayUseCase(w.directory, w.attendance, w.settings, w.clock, lock);
    const body = (d: string) => ({ inAt: w.clock.at(d, '09:30').toISOString(), outAt: null, note: 'x' });
    await expect(setDay.execute({ id: ID.hr, role: 'HR' }, ID.gps, '2026-10-05', body('2026-10-05'))).rejects.toThrow('finalized');
    await expect(setDay.execute({ id: ID.hr, role: 'HR' }, ID.gps, '2026-11-05', body('2026-11-05'))).resolves.toMatchObject({ status: 'PRESENT' });
    await expect(new DeleteDayUseCase(w.attendance, lock).execute(ID.gps, '2026-10-05')).rejects.toThrow('finalized');
  });

  it('its holidays cannot be added, moved or removed', async () => {
    const w = world('2026-11-11T06:00:00Z');
    const rows: Array<{ id: string; date: string; name: string; states: string[]; optional: boolean }> = [{ id: 'h1', date: '2026-10-20', name: 'Diwali', states: [], optional: false }];
    const uc = new HolidayUseCases(
      { all: async () => rows, create: async (h) => ({ ...h, id: 'h2' }), update: async (id, h) => ({ ...h, id }), remove: async (id) => rows.find((r) => r.id === id) ?? null },
      { record: async () => {}, list: async () => [] },
      w.clock,
      lock,
    );
    await expect(uc.save('a', null, { date: '2026-10-21', name: 'X', states: [], optional: false })).rejects.toThrow('finalized');
    await expect(uc.save('a', 'h1', { date: '2026-11-20', name: 'Diwali', states: [], optional: false })).rejects.toThrow('finalized');
    await expect(uc.remove('a', 'h1')).rejects.toThrow('finalized');
    await expect(uc.save('a', null, { date: '2026-11-21', name: 'X', states: [], optional: false })).resolves.toMatchObject({ id: 'h2' });
  });
});
