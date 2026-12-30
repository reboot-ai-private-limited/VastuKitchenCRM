import { afterEach, expect, it, vi } from 'vitest';
import { staffAccessAllowed } from './staffAccess.js';

const lean = vi.hoisted(() => vi.fn());
vi.mock('./hrSettings.schemas.js', () => ({
  DEFAULT_TENANT: 'default',
  EmployeeProfileModel: { findOne: () => ({ select: () => ({ lean }) }) },
}));
afterEach(() => { vi.restoreAllMocks(); });

it('blocks fresh and existing access at the exact cutoff and keeps old sessions blocked after withdrawal', async () => {
  const cutoff = new Date('2026-12-14T18:30:00Z');
  const before = cutoff.getTime() - 1;
  lean.mockResolvedValue({ loginDisabledAt: cutoff });
  const now = vi.spyOn(Date, 'now').mockReturnValue(before);
  expect(await staffAccessAllowed('staff', before)).toBe(true);
  now.mockReturnValue(cutoff.getTime());
  expect(await staffAccessAllowed('staff')).toBe(false);
  expect(await staffAccessAllowed('staff', before)).toBe(false);
  lean.mockResolvedValue({ sessionsInvalidBefore: cutoff });
  expect(await staffAccessAllowed('staff', before)).toBe(false);
  expect(await staffAccessAllowed('staff')).toBe(true);
  lean.mockResolvedValue(null);
  expect(await staffAccessAllowed('staff')).toBe(true);
});
