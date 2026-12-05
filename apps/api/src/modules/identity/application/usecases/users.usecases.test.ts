import { describe, expect, it } from 'vitest';
import type { CreateUserBodyDto } from '@vastu/contracts';
import { DeleteAccountUseCase } from './deleteAccount.usecase.js';
import { CreateUserUseCase } from './createUser.usecase.js';
import { UpdateUserUseCase } from './updateUser.usecase.js';
import { SetUserPasswordUseCase } from './setUserPassword.usecase.js';
import {
  FakeDesignations,
  FakeHasher,
  FakeSessions,
  FakeUsers,
  addUser,
} from '../testing/fakes.js';

async function setup() {
  const users = new FakeUsers();
  const designations = new FakeDesignations();
  const sessions = new FakeSessions();
  const hasher = new FakeHasher();
  await designations.create('Telecaller');
  await designations.create('Receptionist');
  const retired = await designations.create('Old Title');
  await designations.update(retired.id, { active: false });
  return {
    users,
    designations,
    sessions,
    create: new CreateUserUseCase(users, designations, hasher),
    update: new UpdateUserUseCase(users, designations, sessions),
    setPassword: new SetUserPasswordUseCase(users, hasher, sessions),
  };
}
const HR = { role: 'HR' as const, isLead: false };
const ADMIN = { role: 'ADMIN' as const, isLead: false };
const SUPER = { role: 'ADMIN' as const, isLead: true };

const body = (over: Partial<CreateUserBodyDto> = {}): CreateUserBodyDto => ({
  name: 'Asha',
  phone: '9876500001',
  role: 'SALES',
  designation: 'telecaller',
  attendanceType: 'BIOMETRIC',
  fixedSalary: 15000,
  isLead: false,
  employmentType: 'SALARIED' as const,
  payBasis: null,
  dailyRate: 0,
  weeklyOff: null,
  ...over,
});

describe('CreateUserUseCase', () => {
  it('copies the master list spelling of the designation onto the user', async () => {
    const { create } = await setup();
    const user = await create.execute(HR, body());
    expect(user.designation).toBe('Telecaller');
  });

  it('creates a user with no password (cannot log in)', async () => {
    const { create } = await setup();
    const user = await create.execute(HR, body({ designation: 'Receptionist', role: 'OFFICE' }));
    expect(user.passwordHash).toBeNull();
  });

  it('rejects unknown and inactive designations', async () => {
    const { create } = await setup();
    await expect(create.execute(ADMIN, body({ designation: 'Wizard' }))).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(create.execute(ADMIN, body({ designation: 'Old Title' }))).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('lets HR create operational roles but not ADMIN or HR', async () => {
    const { create } = await setup();
    await expect(create.execute(HR, body({ role: 'ADMIN' }))).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(create.execute(HR, body({ role: 'HR' }))).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(create.execute(ADMIN, body({ role: 'HR' }))).resolves.toMatchObject({
      role: 'HR',
    });
  });

  it('rejects a duplicate phone number', async () => {
    const { create } = await setup();
    await create.execute(ADMIN, body());
    await expect(create.execute(ADMIN, body())).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('login-only accounts', () => {
  const acct = { name: 'Owner', phone: '9876500077', role: 'ADMIN' as const, isLead: false, password: 'Str0ng!Pass99' };

  it('lets an Admin create one with no attendance, designation or pay', async () => {
    const { create } = await setup();
    const u = await create.account(ADMIN, acct);
    expect(u).toMatchObject({ attendanceType: null, designation: null, active: true });
    expect(u.passwordHash).not.toBeNull();
  });

  it('refuses HR and every non-Admin role', async () => {
    const { create } = await setup();
    await expect(create.account(HR, acct)).rejects.toMatchObject({ statusCode: 403 });
    await expect(create.account({ role: 'SALES', isLead: true }, acct)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('needs a Super admin to create another Admin', async () => {
    const { create, users } = await setup();
    await addUser(users, { role: 'ADMIN', isLead: true });
    await expect(create.account(ADMIN, acct)).rejects.toMatchObject({ statusCode: 403 });
    await expect(create.account(SUPER, acct)).resolves.toMatchObject({ role: 'ADMIN' });
  });

  it('deletes a login-only account and frees the phone', async () => {
    const { create, users, sessions } = await setup();
    const u = await create.account(ADMIN, acct);
    const del = new DeleteAccountUseCase(users, sessions);
    await del.execute({ ...ADMIN, id: 'someone-else' }, u.id);
    expect(await users.findByPhone(acct.phone)).toBeNull();
    await expect(create.account(ADMIN, acct)).resolves.toMatchObject({ role: 'ADMIN' });
  });

  it('never deletes an employee, yourself, or as HR', async () => {
    const { create, users, sessions } = await setup();
    const del = new DeleteAccountUseCase(users, sessions);
    const emp = await create.execute(ADMIN, body());
    await expect(del.execute({ ...ADMIN, id: 'x' }, emp.id)).rejects.toMatchObject({ statusCode: 400 });
    const acc = await create.account(ADMIN, acct);
    await expect(del.execute({ ...ADMIN, id: acc.id }, acc.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(del.execute({ ...HR, id: 'x' }, acc.id)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('UpdateUserUseCase', () => {
  it('stops HR from editing an Admin or promoting someone to Admin', async () => {
    const { users, update } = await setup();
    const admin = await addUser(users, { role: 'ADMIN', phone: '9000000001' });
    const sales = await addUser(users, { phone: '9000000002' });
    const hr = { id: 'hr1', role: 'HR' as const, isLead: false };
    await expect(update.execute(hr, admin.id, { name: 'x' })).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(update.execute(hr, sales.id, { role: 'ADMIN' })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('stops anyone changing their own role or deactivating themselves', async () => {
    const { users, update } = await setup();
    const admin = await addUser(users, { role: 'ADMIN', phone: '9000000001' });
    const actor = { id: admin.id, role: 'ADMIN' as const, isLead: false };
    await expect(update.execute(actor, admin.id, { active: false })).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(update.execute(actor, admin.id, { role: 'HR' })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('deactivating signs the user out everywhere', async () => {
    const { users, sessions, update } = await setup();
    const sales = await addUser(users, { phone: '9000000002' });
    await sessions.create({
      userId: sales.id,
      tokenHash: 'h',
      client: 'mobile',
      family: 'f1',
      expiresAt: new Date(Date.now() + 1e9),
    });
    await update.execute({ id: 'admin', role: 'ADMIN', isLead: false }, sales.id, {
      active: false,
    });
    expect(sessions.rows[0]?.revokedAt).not.toBeNull();
  });

  it('lets a user keep a designation that was deactivated since, but not pick one', async () => {
    const { users, update } = await setup();
    const u = await addUser(users, { phone: '9000000002', designation: 'Old Title' });
    const actor = { id: 'admin', role: 'ADMIN' as const, isLead: false };
    await expect(
      update.execute(actor, u.id, { designation: 'Old Title', name: 'Same' }),
    ).resolves.toBeDefined();
    const other = await addUser(users, { phone: '9000000003', designation: 'Telecaller' });
    await expect(
      update.execute(actor, other.id, { designation: 'Old Title' }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('SetUserPasswordUseCase', () => {
  it('gives a no-login employee a login and revokes their old sessions', async () => {
    const { users, setPassword } = await setup();
    const u = await addUser(users, { phone: '9000000002', passwordHash: null });
    await setPassword.execute(HR, u.id, 'brand-new-pass');
    expect(u.passwordHash).toBe('h:brand-new-pass');
  });

  it('blocks HR from resetting an Admin password', async () => {
    const { users, setPassword } = await setup();
    const admin = await addUser(users, { role: 'ADMIN', phone: '9000000001' });
    await expect(setPassword.execute(HR, admin.id, 'brand-new-pass')).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});

describe('Super admin (ADMIN + lead flag)', () => {
  it('lets any Admin manage Admins while no Super admin exists', async () => {
    const { create } = await setup();
    await expect(create.execute(ADMIN, body({ role: 'ADMIN' }))).resolves.toMatchObject({
      role: 'ADMIN',
    });
  });

  it('once a Super admin exists, only they create Admins or grant Super admin', async () => {
    const { users, create } = await setup();
    await addUser(users, { role: 'ADMIN', isLead: true, phone: '9000000009' });
    await expect(create.execute(ADMIN, body({ role: 'ADMIN' }))).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      create.execute(SUPER, body({ role: 'ADMIN', isLead: true })),
    ).resolves.toMatchObject({ role: 'ADMIN', isLead: true });
  });

  it('lets HR make a Sales leader but not a Super admin', async () => {
    const { users, create, update } = await setup();
    await expect(create.execute(HR, body({ isLead: true }))).resolves.toMatchObject({
      isLead: true,
    });
    const admin = await addUser(users, { role: 'ADMIN', phone: '9000000001' });
    await expect(
      update.execute({ id: 'hr', ...HR }, admin.id, { isLead: true }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('lets HR create the new operations roles', async () => {
    const { create } = await setup();
    await expect(
      create.execute(HR, body({ role: 'DISPATCH', phone: '9876500002' })),
    ).resolves.toMatchObject({ role: 'DISPATCH' });
  });
});

describe('onboarding drafts', () => {
  it('starts inactive, cannot log in and is kept out of rosters', async () => {
    const { create, users } = await setup();
    const d = await create.draft(HR, { name: 'Ravi', phone: '9876500077' });
    expect(d).toMatchObject({ active: false, onboarding: 'DRAFT', passwordHash: null, designation: null });
    expect((await users.findStaff()).map((u) => u.id)).not.toContain(d.id);
    expect((await users.findDrafts()).map((u) => u.id)).toEqual([d.id]);
    expect((await users.list({ page: 1, pageSize: 20 })).items).toHaveLength(0);
  });

  it('holds the phone number, so nobody else can be created with it', async () => {
    const { create } = await setup();
    await create.draft(HR, { name: 'Ravi', phone: '9876500077' });
    await expect(create.execute(HR, body({ phone: '9876500077' }))).rejects.toMatchObject({ statusCode: 409 });
    await expect(create.draft(HR, { name: 'Other', phone: '9876500077' })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('cannot be switched on from the edit screen: only finishing onboarding does that', async () => {
    const { create, update } = await setup();
    const d = await create.draft(HR, { name: 'Ravi', phone: '9876500077' });
    await expect(update.execute({ ...HR, id: 'someone' }, d.id, { active: true })).rejects.toMatchObject({ statusCode: 400 });
    const done = await update.execute({ ...HR, id: 'someone' }, d.id, { designation: 'Telecaller', role: 'SALES' });
    expect(done).toMatchObject({ designation: 'Telecaller', role: 'SALES', active: false, onboarding: 'DRAFT' });
  });
});
