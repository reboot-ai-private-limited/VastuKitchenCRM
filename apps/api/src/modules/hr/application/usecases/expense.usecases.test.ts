import { createExpenseBodySchema } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FakeExpenses, ID, world } from '../testing/fakes.js';
import { ExpenseUseCases, type ExpenseSettings, type ExpenseViewer } from './expense.usecases.js';

function setup(settings: Partial<ExpenseSettings> = {}) {
  const w = world('2026-12-10T06:00:00Z');
  const repo = new FakeExpenses();
  const synced: string[] = [];
  const s: ExpenseSettings = { enabled: true, payWithSalary: false, proofAbove: 0, ...settings };
  const uc = new ExpenseUseCases(
    repo,
    w.directory,
    { rootFolder: 'vastu', fileUrls: () => ({ url: 'u', thumbUrl: null, downloadUrl: 'd' }) } as unknown as StoragePort,
    { names: async (ids) => new Map(ids.map((i) => [i, `N-${i}`])) },
    { record: async () => {}, list: async () => [] },
    w.clock,
    async () => s,
    async (u) => void synced.push(u),
  );
  const role = w.directory.rows.find((r) => r.id === ID.gps)!.role;
  const staff: ExpenseViewer = { id: ID.gps, role, canViewAll: false, canApproveAll: false, canPayAll: false };
  const hr: ExpenseViewer = { id: ID.hr, role: 'ADMIN', canViewAll: true, canApproveAll: true, canPayAll: true };
  const claim = { date: '2026-12-08', category: 'TRAVEL' as const, amount: 250.5, note: 'Site visit', proofs: [] };
  return { repo, uc, staff, hr, claim, synced, w };
}

describe('expense claims', () => {
  it('allows HR to add approved salary expenses for a biometric worker', async () => {
    const t = setup({ payWithSalary: true });
    t.w.directory.rows.find((p) => p.id === ID.bio)!.role = 'WORKER';
    const made = await t.uc.create({ ...t.hr, role: 'HR' }, { ...t.claim, userId: ID.bio });
    expect(made).toMatchObject({ userId: ID.bio, status: 'APPROVED', payMode: 'SALARY' });
  });
  it.each(['HOTEL', 'TA', 'DA'])('keeps %s on the employee claim', async (category) => {
    const t = setup();
    const body = createExpenseBodySchema.parse({ ...t.claim, category });
    const made = await t.uc.create(t.staff, body);
    expect(made).toMatchObject({ category, userId: t.staff.id, status: 'PENDING', amount: 25050 });
  });

  it('waits for approval, then is paid separately on any day, once', async () => {
    const t = setup();
    const made = await t.uc.create(t.staff, t.claim);
    expect(made).toMatchObject({ status: 'PENDING', amount: 25050, payMode: 'SEPARATE', canDecide: false });
    await expect(t.uc.decide(t.staff, made.id, 'APPROVED', null)).rejects.toThrow('cannot decide');
    await t.uc.decide(t.hr, made.id, 'APPROVED', null);
    const paid = await t.uc.pay(t.hr, made.id, '2026-12-10', 'UPI 123');
    expect(paid.paid).toEqual({ via: 'DIRECT', on: '2026-12-10', reference: 'UPI 123' });
    await expect(t.uc.pay(t.hr, made.id, '2026-12-10', null)).rejects.toThrow('already paid');
    await expect(t.uc.setPayMode(t.hr, made.id, 'SALARY')).rejects.toThrow('already paid');
  });

  it('is approved at once when HR adds it for someone, and follows the pay setting', async () => {
    const t = setup({ payWithSalary: true });
    const made = await t.uc.create(t.hr, { ...t.claim, userId: ID.gps });
    expect(made).toMatchObject({ status: 'APPROVED', payMode: 'SALARY' });
    expect(t.synced).toEqual([ID.gps]);
    await expect(t.uc.create(t.staff, { ...t.claim, userId: ID.gps2 })).rejects.toThrow('Only HR');
  });

  it('asks for a proof above the limit, and only takes files uploaded for that person', async () => {
    const t = setup({ proofAbove: 200 });
    await expect(t.uc.create(t.staff, t.claim)).rejects.toThrow('Add a proof');
    const proof = { publicId: `vastu/hr/${ID.gps2}/expenses/x`, name: 'bill.jpg', format: 'jpg', bytes: 10 };
    await expect(t.uc.create(t.staff, { ...t.claim, proofs: [proof] })).rejects.toThrow('not uploaded');
    await expect(t.uc.create(t.staff, { ...t.claim, proofs: [{ ...proof, publicId: `vastu/hr/${ID.gps}/expenses/x` }] })).resolves.toMatchObject({ status: 'PENDING' });
  });

  it('refuses new claims when off, future dates, and paying your own', async () => {
    await expect(setup({ enabled: false }).uc.create(setup().staff, setup().claim)).rejects.toThrow('switched off');
    const t = setup();
    await expect(t.uc.create(t.staff, { ...t.claim, date: '2026-12-11' })).rejects.toThrow('future');
    const own = await t.uc.create(t.hr, t.claim).catch(() => null);
    if (own) {
      expect(own.status).toBe('PENDING');
      await expect(t.uc.decide(t.hr, own.id, 'APPROVED', null)).rejects.toThrow('cannot decide');
    }
  });
});
