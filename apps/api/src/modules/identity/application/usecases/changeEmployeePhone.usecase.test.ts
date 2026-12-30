import { describe, expect, it, vi } from 'vitest';
import { changeEmployeePhoneSchema, userSchema } from '@vastu/contracts';
import { ChangeEmployeePhoneUseCase } from './changeEmployeePhone.usecase.js';
import {
  FakeSessions,
  FakeUsers,
  FakeTokens,
  addUser,
  fakeSigner,
  makeIssuer,
} from '../testing/fakes.js';
import { SessionIssuer } from '../services/sessionIssuer.js';
import { toUserDto } from '../../interface/user.mapper.js';

const admin = { id: 'admin', role: 'ADMIN' as const, isLead: false };
const replacement = '9876543201';
const setup = (exited = false) => {
  const users = new FakeUsers();
  const sessions = new FakeSessions();
  const change = new ChangeEmployeePhoneUseCase(users, sessions, async () => exited);
  return { users, sessions, change };
};

describe('employee mobile number', () => {
  it('changes only the number on the existing account, records the actor and frees it for another employee', async () => {
    const { users, sessions, change } = setup();
    const a = await addUser(users);
    const b = await addUser(users, { phone: '9876543211' });
    const before = { ...a };
    const issuer = makeIssuer(sessions, new FakeTokens());
    await issuer.issue(a, 'mobile');
    await issuer.issue(a, 'web');
    await issuer.issue(b, 'mobile');
    await change.execute(
      admin,
      a.id,
      changeEmployeePhoneSchema.parse({ previousPhone: a.phone, phone: '+91 ' + replacement }),
    );
    expect(a).toMatchObject({ ...before, phone: replacement });
    expect(users.phoneHistory[0]).toMatchObject({
      before: before.phone,
      after: replacement,
      byId: admin.id,
      at: expect.any(Date),
    });
    expect(sessions.rows.map((s) => !!s.revokedAt)).toEqual([true, true, false]);
    await change.execute(admin, b.id, { previousPhone: b.phone, phone: before.phone });
    expect((await users.findByPhone(before.phone))?.id).toBe(b.id);
  });

  it('requires confirmed exit even for an inactive account and preserves exited staff history', async () => {
    for (const exited of [false, true]) {
      const { users, change } = setup(exited);
      const u = await addUser(users, { active: false });
      const previousPhone = u.phone;
      const task = change.execute(admin, u.id, { previousPhone, phone: null });
      if (!exited) {
        await expect(task).rejects.toMatchObject({ statusCode: 409 });
        expect(u.phone).toBe(previousPhone);
      } else {
        await task;
        expect(u).toMatchObject({ phone: '', active: false });
        expect(userSchema.safeParse(toUserDto(u, 'ADMIN')).success).toBe(true);
        expect(await users.findByPhone(previousPhone)).toBeNull();
        expect(users.phoneHistory[0]?.after).toBeNull();
        await addUser(users, { phone: previousPhone });
      }
    }
  });

  it('rejects HR, stale submissions and duplicate primary or extra login numbers', async () => {
    const { users, change } = setup();
    const u = await addUser(users);
    const customer = await addUser(users, {
      role: 'CUSTOMER',
      phone: '9876543290',
      additionalPhones: [replacement],
    });
    const draft = await addUser(users, { onboarding: 'DRAFT', phone: '9876543291' });
    const body = { previousPhone: u.phone, phone: replacement };
    await expect(change.execute({ ...admin, role: 'HR' }, u.id, body)).rejects.toMatchObject({
      statusCode: 403,
    });
    for (const account of [customer, draft]) {
      await expect(change.execute(admin, account.id, body)).rejects.toMatchObject({
        statusCode: 404,
      });
    }
    for (const phone of [customer.phone, draft.phone, replacement]) {
      await expect(change.execute(admin, u.id, { ...body, phone })).rejects.toMatchObject({
        statusCode: 409,
      });
    }
    await expect(
      change.execute(admin, u.id, { previousPhone: 'stale', phone: null }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(users.phoneHistory).toHaveLength(0);
    expect(changeEmployeePhoneSchema.safeParse({ ...body, phone: '' }).success).toBe(false);
  });

  it('respects Super admin controls and rejects concurrent updates', async () => {
    const { users, change } = setup();
    const u = await addUser(users, { role: 'ADMIN', isLead: true });
    const body = { previousPhone: u.phone, phone: replacement };
    await expect(change.execute(admin, u.id, body)).rejects.toMatchObject({ statusCode: 403 });
    vi.spyOn(users, 'changeEmployeePhone').mockResolvedValue(false);
    await expect(change.execute({ ...admin, isLead: true }, u.id, body)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('rejects an in-flight sign-in when the number has changed', async () => {
    const { users, sessions } = setup();
    const issuer = new SessionIssuer(
      sessions,
      fakeSigner,
      new FakeTokens(),
      { staffDays: 30, customerDays: 90 },
      undefined,
      null,
      undefined,
      async () => false,
    );
    await expect(issuer.issue(await addUser(users), 'web')).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(sessions.rows[0]?.revokedAt).toBeInstanceOf(Date);
  });
});
