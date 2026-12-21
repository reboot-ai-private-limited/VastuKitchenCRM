import { describe, expect, it } from 'vitest';
import type { DeviceContext } from '../../domain/signIn.js';
import { LoginUseCase } from './login.usecase.js';
import { RefreshSessionUseCase } from './refreshSession.usecase.js';
import { RemoveCustomerPhoneUseCase } from './customers.usecase.js';
import { RequestOtpUseCase, VerifyOtpUseCase } from './otp.usecase.js';
import { GetUserAccessUseCase, ListSignInsUseCase } from './signIns.usecases.js';
import {
  FakeHasher,
  FakeInvites,
  FakeOtpSender,
  FakeOtps,
  FakeSessions,
  FakeSignIns,
  FakeTokens,
  FakeUsers,
  addUser,
  makeIssuer,
} from '../testing/fakes.js';

const MAIN = '9876543210';
const EXTRA = '9000000001';
const phone: DeviceContext = {
  deviceId: 'install-1',
  deviceName: 'Pixel 8',
  platform: 'Android',
  osVersion: '16',
  browser: null,
  appVersion: '1.0',
};

async function setup() {
  const users = new FakeUsers();
  const sessions = new FakeSessions();
  const signIns = new FakeSignIns();
  const tokens = new FakeTokens();
  const issuer = makeIssuer(sessions, tokens, undefined, signIns);
  const customer = await addUser(users, {
    name: 'Asha',
    role: 'CUSTOMER',
    additionalPhones: [EXTRA],
  });
  const login = new LoginUseCase(users, new FakeHasher(), issuer);
  return {
    users,
    sessions,
    signIns,
    tokens,
    issuer,
    customer,
    login,
    get: new GetUserAccessUseCase(users, signIns),
    list: new ListSignInsUseCase(users, signIns),
  };
}

describe('sign-in tracking', () => {
  it('records which number and handset signed in, and keeps the number across a refresh', async () => {
    const t = await setup();
    const first = await t.login.execute({ phone: EXTRA, password: 'secret-pass' }, 'mobile', phone);
    const refresh = new RefreshSessionUseCase(t.sessions, t.users, t.tokens, t.issuer);
    await refresh.execute(first.refreshToken, 'mobile', { ...phone, deviceId: null });

    const access = await t.get.execute('ADMIN', t.customer.id);
    expect(access.status).toBe('APP');
    expect(access.devices).toHaveLength(1);
    expect(access.devices[0]).toMatchObject({ phone: EXTRA, deviceName: 'Pixel 8', signInCount: 1 });
    expect(access.numbers.map((n) => [n.phone, n.app])).toEqual([
      [MAIN, false],
      [EXTRA, true],
    ]);
  });

  it('a removed number is signed out and drops off the screen', async () => {
    const t = await setup();
    await t.login.execute({ phone: EXTRA, password: 'secret-pass' }, 'web');
    await t.login.execute({ phone: MAIN, password: 'secret-pass' }, 'web');
    await new RemoveCustomerPhoneUseCase(t.users, t.sessions, new FakeInvites()).execute(t.customer.id, EXTRA);

    expect(t.sessions.rows.map((s) => [s.phone, s.revokedAt !== null])).toEqual([
      [EXTRA, true],
      [MAIN, false],
    ]);
    const access = await t.get.execute('ADMIN', t.customer.id);
    expect(access.devices.map((d) => d.phone)).toEqual([MAIN]);
  });

  it('a code only works with the number it was sent to', async () => {
    const t = await setup();
    const otps = new FakeOtps();
    const sender = new FakeOtpSender();
    await new RequestOtpUseCase(t.users, otps, sender, t.tokens).execute(EXTRA);
    const verify = new VerifyOtpUseCase(t.users, otps, t.tokens, t.issuer);
    const code = sender.sent[0]!.code;
    await expect(verify.execute({ phone: MAIN, code }, 'web')).rejects.toMatchObject({
      code: 'INVALID_OTP',
    });
    await verify.execute({ phone: EXTRA, code }, 'web');
    expect(t.signIns.rows[0]).toMatchObject({ phone: EXTRA, method: 'OTP' });
  });

  it('shows customers to Office and staff to HR, never the other way or to Sales', async () => {
    const t = await setup();
    const staff = await addUser(t.users, { name: 'Ravi', phone: '9111111111' });
    await addUser(t.users, { name: 'Boss', phone: '9222222222', role: 'ADMIN' });
    await addUser(t.users, { name: 'Floor', phone: '9333333333', role: 'FACTORY', passwordHash: null });
    const q = { filter: 'all' as const, page: 1, pageSize: 25 };

    const forHr = await t.list.execute('HR', { ...q, kind: 'staff' });
    expect(forHr.items.map((i) => [i.name, i.status])).toEqual([
      ['Floor', 'NO_LOGIN'],
      ['Ravi', 'NEVER'],
    ]);
    expect(forHr.counts.never).toBe(1);
    expect((await t.list.execute('OFFICE', { ...q, kind: 'customer' })).total).toBe(1);

    await expect(t.list.execute('HR', { ...q, kind: 'customer' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(t.list.execute('OFFICE', { ...q, kind: 'staff' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(t.list.execute('SALES', { ...q, kind: 'customer' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(t.get.execute('OFFICE', staff.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(t.get.execute('HR', t.customer.id)).rejects.toMatchObject({ statusCode: 404 });
  });
});
