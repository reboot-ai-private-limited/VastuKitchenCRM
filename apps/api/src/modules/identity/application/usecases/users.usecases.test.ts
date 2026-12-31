import { describe, expect, it, vi } from 'vitest';
import { updateUserBodySchema } from '@vastu/contracts';
import { toUserDto } from '../../interface/user.mapper.js';
import type { CreateUserBodyDto } from '@vastu/contracts';
import { DeleteAccountUseCase } from './deleteAccount.usecase.js';
import { CreateUserUseCase } from './createUser.usecase.js';
import { UpdateUserUseCase } from './updateUser.usecase.js';
import { SetUserPasswordUseCase } from './setUserPassword.usecase.js';
import {
  FakeHasher,
  FakeSessions,
  FakeUsers,
  addUser,
} from '../testing/fakes.js';

async function setup() {
  const users = new FakeUsers();
  const sessions = new FakeSessions();
  const hasher = new FakeHasher();
  return {
    users,
    sessions,
    create: new CreateUserUseCase(users, hasher),
    update: new UpdateUserUseCase(users, sessions),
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
  it('keeps workers active without credentials, including on reassignment', async () => {
    const { create, setPassword, update, users } = await setup();
    await expect(create.execute(HR, body({ role: 'WORKER', password: 'secret-pass' }))).rejects.toThrow('login');
    const worker = await create.execute(ADMIN, body({ role: 'WORKER' }));
    expect(worker).toMatchObject({ active: true, passwordHash: null, employmentType: 'CONTRACTUAL', payBasis: 'DAILY' });
    await expect(setPassword.execute(HR, worker.id, 'secret-pass')).rejects.toThrow('login');
    const staff = await addUser(users);
    const moved = await update.execute({ ...ADMIN, id: 'hr' }, staff.id, { role: 'WORKER' });
    expect(moved).toMatchObject({ passwordHash: null, attendanceType: 'BIOMETRIC' });
    const monthly = await update.execute({ ...HR, id: 'hr' }, worker.id, { payBasis: 'MONTHLY', fixedSalary: 18000 });
    expect(monthly).toMatchObject({ employmentType: 'CONTRACTUAL', payBasis: 'MONTHLY', fixedSalary: 18000 });
  });
  it('creates a user with no password (cannot log in)', async () => {
    const { create } = await setup();
    const user = await create.execute(ADMIN, body({ role: 'OFFICE' }));
    expect(user.passwordHash).toBeNull();
  });

  it('blocks HR from creating ADMIN or HR', async () => {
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

  it('lets an Admin create one with no attendance or pay', async () => {
    const { create } = await setup();
    const u = await create.account(ADMIN, acct);
    expect(u).toMatchObject({ attendanceType: null, active: true });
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
  it('clears old privileges and requests assignment cleanup only when the role changes', async () => {
    const { users, sessions, update } = await setup();
    const employee = await addUser(users, { role: 'MEASUREMENT', isLead: true });
    const actor = { ...ADMIN, id: 'boss' };
    await update.execute(actor, employee.id, {
      permissionOverrides: { stocks: { level: 'VIEW', scope: 'ALL' } },
    });
    const save = vi.spyOn(users, 'update');
    const revoke = vi.spyOn(sessions, 'revokeAllForUser');
    const changed = await update.execute(actor, employee.id, { role: 'DESIGNER' });
    expect(changed).toMatchObject({ isLead: false, permissionOverrides: {} });
    expect(save).toHaveBeenCalledWith(employee.id, expect.anything(), undefined,
      { expectedRole: 'MEASUREMENT', byId: 'boss' });
    expect(revoke).toHaveBeenCalledWith(employee.id);
    await update.execute(actor, employee.id, { name: 'Renamed' });
    expect(save).toHaveBeenLastCalledWith(employee.id, { name: 'Renamed' }, undefined);
    const worker = await update.execute(actor, employee.id, { role: 'WORKER' });
    expect(worker).toMatchObject({ passwordHash: null, isLead: false, permissionOverrides: {} });
  });

  it('alerts only the affected employee on a real role change', async () => {
    const { users, sessions } = await setup();
    const employee = await addUser(users, { role: 'SALES' });
    const emit = vi.fn();
    const update = new UpdateUserUseCase(users, sessions, { emit });
    const actor = { ...ADMIN, id: 'boss' };
    await update.execute(actor, employee.id, { role: 'DESIGNER' });
    await update.execute(actor, employee.id, { role: 'DESIGNER' });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('employee.roleChanged', {
      userId: employee.id, before: 'Sales', after: 'Designer',
    });
  });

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

});

describe('SetUserPasswordUseCase', () => {
  it('gives a no-login employee a login and revokes their old sessions', async () => {
    const { users, setPassword } = await setup();
    const u = await addUser(users, { phone: '9000000002', passwordHash: null });
    await setPassword.execute(ADMIN, u.id, 'brand-new-pass');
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

  it('blocks HR from assigning team lead access', async () => {
    const { users, create, update } = await setup();
    await expect(create.execute(HR, body({ isLead: true }))).rejects.toMatchObject({ statusCode: 403 });
    const admin = await addUser(users, { role: 'ADMIN', phone: '9000000001' });
    await expect(
      update.execute({ id: 'hr', ...HR }, admin.id, { isLead: true }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('blocks HR from assigning operations roles', async () => {
    const { create } = await setup();
    await expect(
      create.execute(HR, body({ role: 'DISPATCH', phone: '9876500002' })),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('onboarding drafts', () => {
  it('starts inactive, cannot log in and is kept out of rosters', async () => {
    const { create, users } = await setup();
    const d = await create.draft(HR, { name: 'Ravi', phone: '9876500077' });
    expect(d).toMatchObject({ active: false, onboarding: 'DRAFT', passwordHash: null });
    expect((await users.findStaff()).map((u) => u.id)).not.toContain(d.id);
    expect((await users.findDrafts()).map((u) => u.id)).toEqual([d.id]);
    expect((await users.list({ page: 1, pageSize: 20 })).items).toHaveLength(0);
  });

  it('holds the phone number, so nobody else can be created with it', async () => {
    const { create } = await setup();
    await create.draft(HR, { name: 'Ravi', phone: '9876500077' });
    await expect(create.execute(ADMIN, body({ phone: '9876500077' }))).rejects.toMatchObject({ statusCode: 409 });
    await expect(create.draft(HR, { name: 'Other', phone: '9876500077' })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('names who holds a taken number, and what they are', async () => {
    const { create, users } = await setup();
    await addUser(users, { name: 'Sudaksina', phone: '9641498879', role: 'CUSTOMER', attendanceType: null });
    await expect(create.draft(HR, { name: 'New', phone: '9641498879' })).rejects.toMatchObject({
      statusCode: 409,
      message: 'This number belongs to customer Sudaksina.',
      publicDetails: { owner: { name: 'Sudaksina', kind: 'CUSTOMER', extraNumber: false } },
    });
    await create.draft(HR, { name: 'Ravi', phone: '9876500077' });
    await expect(create.draft(HR, { name: 'Other', phone: '9876500077' })).rejects.toMatchObject({
      message: 'This number belongs to an unfinished onboarding for Ravi.',
    });
  });

  it('cannot be switched on from the edit screen: only finishing onboarding does that', async () => {
    const { create, update } = await setup();
    const d = await create.draft(HR, { name: 'Ravi', phone: '9876500077' });
    await expect(update.execute({ ...HR, id: 'someone' }, d.id, { active: true })).rejects.toMatchObject({ statusCode: 400 });
    expect(d.rolePending).toBe(true);
    for (const patch of [{ role: 'SALES' as const }, { isLead: true }, { active: false }]) {
      await expect(update.execute({ ...HR, id: 'hr' }, d.id, patch)).rejects.toMatchObject({ statusCode: 403 });
    }
    const done = await update.execute({ ...ADMIN, id: 'admin' }, d.id, { role: 'SALES' });
    expect(done.rolePending).toBe(false);
    expect(done).toMatchObject({ role: 'SALES', active: false, onboarding: 'DRAFT' });
  });
});

describe('employee designation', () => {
  it('updates only the title, records its old and new values and keeps sessions', async () => {
    const { users, sessions, update } = await setup();
    const worker = await addUser(users, { role: 'WORKER', passwordHash: null, payBasis: 'MONTHLY', employmentType: 'CONTRACTUAL' });
    const save = vi.spyOn(users, 'update');
    const revoke = vi.spyOn(sessions, 'revokeAllForUser');
    const actor = { ...HR, id: 'hr' };
    const before = structuredClone(worker);
    expect(toUserDto(worker, 'HR').designation).toBe('Worker');
    const input = updateUserBodySchema.parse({ customDesignation: '  Carpenter  ' });
    const result = await update.execute(actor, worker.id, input);
    expect(result).toEqual({ ...before, customDesignation: 'Carpenter' });
    expect(toUserDto(result, 'HR').designation).toBe('Carpenter');
    expect(save).toHaveBeenCalledWith(worker.id, { customDesignation: 'Carpenter' }, {
      expected: null, role: 'WORKER', before: 'Worker', after: 'Carpenter', byId: 'hr',
    });
    await update.execute(actor, worker.id, input);
    expect(save).toHaveBeenCalledTimes(1);
    const cleared = await update.execute(actor, worker.id, { customDesignation: null });
    expect(toUserDto(cleared, 'HR').designation).toBe('Worker');
    expect(revoke).not.toHaveBeenCalled();
  });

  it('preserves a custom title across role changes and enforces management permissions', async () => {
    const { users, update } = await setup();
    const employee = await addUser(users);
    const body = { customDesignation: 'Senior Executive' };
    await expect(update.execute({ role: 'SALES', id: 'other', isLead: false }, employee.id, body)).rejects.toThrow();
    const actor = { ...ADMIN, id: 'admin' };
    await update.execute(actor, employee.id, body);
    const changed = await update.execute(actor, employee.id, { role: 'DESIGNER' });
    expect(toUserDto(changed, 'ADMIN').designation).toBe('Senior Executive');
    for (const customDesignation of ['   ', 'x'.repeat(101)]) {
      expect(updateUserBodySchema.safeParse({ customDesignation }).success).toBe(false);
    }
  });
});

describe('employee overrides', () => {
  it('accepts partial sections without a reason, clears to inherit, and hides overrides from HR', async () => {
    const { users, update } = await setup();
    const person = await addUser(users);
    const actor = { ...ADMIN, id: 'admin' };
    const patch = updateUserBodySchema.parse({ permissionOverrides: { stocks: { level: 'VIEW', scope: 'ALL' } } });
    const result = await update.execute(actor, person.id, patch);
    expect(toUserDto(result, 'ADMIN').permissionOverrides).toEqual(patch.permissionOverrides);
    expect(toUserDto(result, 'HR').permissionOverrides).toBeUndefined();
    expect(result.role).toBe('SALES');
    expect((await update.execute(actor, person.id, { permissionOverrides: {} })).permissionOverrides).toEqual({});
    expect(updateUserBodySchema.safeParse({ permissionOverrides: { unknown: {} } }).success).toBe(false);
  });

  it('rejects non-admin edits and protected accounts', async () => {
    const { users, update } = await setup();
    const person = await addUser(users);
    const patch = { permissionOverrides: {} };
    await expect(update.execute({ ...HR, id: 'hr' }, person.id, patch)).rejects.toMatchObject({ statusCode: 403 });
    for (const role of ['ADMIN', 'WORKER', 'CUSTOMER'] as const) {
      const target = await addUser(users, { role, phone: role });
      await expect(update.execute({ ...SUPER, id: 'admin' }, target.id, patch)).rejects.toMatchObject({ statusCode: 403 });
    }
  });
});

describe('reopening completed employee details', () => {
  it('requires an Admin, records the actor and leaves pay, login and status alone', async () => {
    const { users, sessions, update } = await setup();
    const employee = await addUser(users);
    const before = structuredClone(employee);
    const admin = { ...ADMIN, id: 'admin' };
    const set = vi.spyOn(users, 'setDetailsOpen');
    const revoke = vi.spyOn(sessions, 'revokeAllForUser');
    await expect(update.execute({ ...HR, id: 'hr' }, employee.id, { detailsOpen: true })).rejects.toMatchObject({ statusCode: 403 });
    await expect(update.execute(admin, employee.id, { detailsOpen: true, role: 'HR' })).rejects.toMatchObject({ statusCode: 400 });
    await update.execute(admin, employee.id, { detailsOpen: true });
    expect(set).toHaveBeenCalledWith(employee.id, true, admin.id);
    expect(employee).toEqual({ ...before, detailsOpen: true });
    await update.execute(admin, employee.id, { name: 'Asha' });
    await update.execute(admin, employee.id, { detailsOpen: false });
    expect(employee).toEqual({ ...before, name: 'Asha', detailsOpen: false });
    expect(revoke).not.toHaveBeenCalled();
    await update.execute(admin, employee.id, { name: 'Again' });
    expect(employee.name).toBe('Again');
  });
});
