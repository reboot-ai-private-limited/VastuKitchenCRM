import { describe, expect, it } from 'vitest';
import { ApplyDesignationRoleUseCase, CreateDesignationUseCase, ListDesignationsUseCase, UpdateDesignationUseCase } from './designations.usecase.js';
import { FakeDesignations, FakeSessions, FakeUsers, addUser } from '../testing/fakes.js';

const HR = { role: 'HR' as const, isLead: false };
const ADMIN = { role: 'ADMIN' as const, isLead: true };

describe('UpdateDesignationUseCase', () => {
  it('renames the master entry AND the copied text on every user holding it', async () => {
    const designations = new FakeDesignations();
    const users = new FakeUsers();
    const d = await designations.create('Front Desk');
    await addUser(users, { designation: 'Front Desk', phone: '9000000001' });
    await addUser(users, { designation: 'Front Desk', phone: '9000000002' });
    await addUser(users, { designation: 'Telecaller', phone: '9000000003' });

    await new UpdateDesignationUseCase(designations, users).execute(d.id, {
      name: 'Front Desk Executive',
    });

    expect(users.rows.map((u) => u.designation)).toEqual([
      'Front Desk Executive',
      'Front Desk Executive',
      'Telecaller',
    ]);
  });

  it('refuses a rename that collides with another entry', async () => {
    const designations = new FakeDesignations();
    const a = await designations.create('A');
    await designations.create('B');
    await expect(
      new UpdateDesignationUseCase(designations, new FakeUsers()).execute(a.id, { name: 'b' }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('deactivating leaves existing users untouched', async () => {
    const designations = new FakeDesignations();
    const users = new FakeUsers();
    const d = await designations.create('Old');
    await addUser(users, { designation: 'Old' });
    await new UpdateDesignationUseCase(designations, users).execute(d.id, { active: false });
    expect(users.rows[0]?.designation).toBe('Old');
  });
});

describe('the access a designation carries', () => {
  it('is set on create and update, and shows with the head count', async () => {
    const designations = new FakeDesignations();
    const users = new FakeUsers();
    const created = await new CreateDesignationUseCase(designations, users).execute('Telecaller', 'SALES', HR);
    expect(created).toMatchObject({ role: 'SALES', people: 0 });
    await addUser(users, { designation: 'Telecaller', phone: '9000000001' });
    await addUser(users, { designation: 'telecaller', phone: '9000000002' });
    const listed = await new ListDesignationsUseCase(designations, users).execute(false);
    expect(listed).toMatchObject([{ name: 'Telecaller', role: 'SALES', people: 2 }]);
    const upd = await new UpdateDesignationUseCase(designations, users).execute(created.id, { role: 'DESIGNER' }, HR);
    expect(upd).toMatchObject({ role: 'DESIGNER', people: 2 });
  });

  it('only hands out an access the caller may', async () => {
    const designations = new FakeDesignations();
    const users = new FakeUsers();
    await expect(new CreateDesignationUseCase(designations, users).execute('Boss', 'ADMIN', HR)).rejects.toMatchObject({ statusCode: 403 });
    await expect(new CreateDesignationUseCase(designations, users).execute('Hr person', 'HR', HR)).rejects.toMatchObject({ statusCode: 403 });
    // No caller, no access to hand out.
    await expect(new CreateDesignationUseCase(designations, users).execute('Nobody', 'SALES')).rejects.toMatchObject({ statusCode: 403 });
    // A designation must say what its people work as.
    await expect(new CreateDesignationUseCase(designations, users).execute('Plain', null, HR)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('changing it leaves the people already in it alone', async () => {
    const designations = new FakeDesignations();
    const users = new FakeUsers();
    const d = await designations.create('Designer', 'DESIGNER');
    const u = await addUser(users, { designation: 'Designer', role: 'DESIGNER', phone: '9000000001' });
    await new UpdateDesignationUseCase(designations, users).execute(d.id, { role: 'OFFICE' }, HR);
    expect(users.rows.find((x) => x.id === u.id)?.role).toBe('DESIGNER');
  });

  it('can then be applied to everyone who holds it, skipping those the caller may not manage', async () => {
    const designations = new FakeDesignations();
    const users = new FakeUsers();
    const sessions = new FakeSessions();
    const d = await designations.create('Designer', 'OFFICE');
    const a = await addUser(users, { designation: 'Designer', role: 'DESIGNER', phone: '9000000001' });
    const b = await addUser(users, { designation: 'Designer', role: 'OFFICE', phone: '9000000002' });
    const boss = await addUser(users, { designation: 'Designer', role: 'ADMIN', phone: '9000000003' });
    const other = await addUser(users, { designation: 'Telecaller', role: 'SALES', phone: '9000000004' });
    const uc = new ApplyDesignationRoleUseCase(designations, users, sessions);
    expect(await uc.execute(HR, d.id)).toEqual({ changed: 1, skipped: 1 });
    expect(users.rows.map((u) => [u.id, u.role])).toEqual([[a.id, 'OFFICE'], [b.id, 'OFFICE'], [boss.id, 'ADMIN'], [other.id, 'SALES']]);
    expect(await uc.execute(ADMIN, d.id)).toEqual({ changed: 1, skipped: 0 });
    const none = await designations.create('Unset');
    await expect(uc.execute(HR, none.id)).rejects.toMatchObject({ statusCode: 400 });
  });
});
