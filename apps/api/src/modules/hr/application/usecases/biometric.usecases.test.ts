import { describe, expect, it } from 'vitest';
import { AppError } from '@/shared/errors/AppError.js';
import type {
  BiometricDevice,
  BiometricDeviceRepositoryPort,
  BiometricProviderPort,
  EmployeeBiometric,
  EmployeeBiometricRepositoryPort,
  EnrolOutcome,
  HrAuditPort,
  StaffDirectoryPort,
  WorkLocation,
  WorkLocationRepositoryPort,
} from '../../domain/ports.js';
import { BiometricUseCases, WorkLocationUseCases } from './biometric.usecases.js';

class Locations implements WorkLocationRepositoryPort {
  rows: WorkLocation[] = [];
  async list() { return this.rows.map((r) => ({ ...r })); }
  async find(id: string) { return this.rows.find((r) => r.id === id) ?? null; }
  async create(l: Omit<WorkLocation, 'id'>) { const r = { ...l, id: `l${this.rows.length + 1}` }; this.rows.push(r); return { ...r }; }
  async update(id: string, p: Partial<Omit<WorkLocation, 'id'>>) { const r = this.rows.find((x) => x.id === id); if (!r) return null; Object.assign(r, p); return { ...r }; }
  async remove(id: string) { const n = this.rows.length; this.rows = this.rows.filter((r) => r.id !== id); return this.rows.length < n; }
}
class Devices implements BiometricDeviceRepositoryPort {
  rows: BiometricDevice[] = [];
  async list() { return this.rows.map((r) => ({ ...r })); }
  async find(id: string) { return this.rows.find((r) => r.id === id) ?? null; }
  async findBySerial(provider: string, serial: string) { return this.rows.find((r) => r.provider === provider && r.serial === serial) ?? null; }
  async create(d: Omit<BiometricDevice, 'id'>) { const r = { ...d, id: `d${this.rows.length + 1}` }; this.rows.push(r); return { ...r }; }
  async update(id: string, p: Partial<BiometricDevice>) { const r = this.rows.find((x) => x.id === id); if (!r) return null; Object.assign(r, p); return { ...r }; }
}
class People implements EmployeeBiometricRepositoryPort {
  rows: EmployeeBiometric[] = [];
  async find(userId: string) { return this.rows.find((r) => r.userId === userId) ?? null; }
  async all() { return this.rows.map((r) => ({ ...r })); }
  async save(b: EmployeeBiometric) { this.rows = [...this.rows.filter((r) => r.userId !== b.userId), { ...b }]; }
}
const audit: HrAuditPort = { async record() {}, async list() { return []; } };
const NOW = new Date('2026-12-04T10:00:00Z');
const clock = { now: () => NOW, dateOf: (at: Date) => at.toISOString().slice(0, 10) };

function provider(result: EnrolOutcome = 'added'): BiometricProviderPort & { enrolled: string[]; created: number } {
  return {
    name: 'SALARYBOX',
    enrolled: [],
    created: 0,
    configured: () => true,
    async listDevices() {
      return [
        { serial: 'A1', name: 'Factory', model: 'X', lastActive: new Date('2026-12-04T09:00:00Z') },
        { serial: 'B2', name: null, model: null, lastActive: null },
      ];
    },
    async listDeviceStaff(serial) { return serial === 'A1' ? [{ providerStaffId: 's1', name: 'Amit', biometricId: '7' }] : []; },
    async listStaff() { return [{ providerStaffId: 's1', name: 'Amit', phoneLast4: '0011' }, { providerStaffId: 's2', name: 'Bina', phoneLast4: null }]; },
    async listPunches() { return []; },
    async addPunch() {},
    async movePunch() {},
    async ensureStaff() { this.created++; return 'sb-1'; },
    async enrol(serial, ids) { this.enrolled.push(serial); return ids.map((providerStaffId) => ({ providerStaffId, biometricId: '12', result })); },
  };
}

function setup(result: EnrolOutcome = 'added') {
  const locations = new Locations();
  const devices = new Devices();
  const people = new People();
  const prov = provider(result);
  const staff: StaffDirectoryPort = {
    async all() { return []; },
    async one(id) {
      return id === 'u1' ? ({ id: 'u1', name: 'Amit Roy', phone: '9000000011' } as never) : id === 'u2' ? ({ id: 'u2', name: 'No Phone', phone: null } as never) : null;
    },
  };
  return {
    locations, devices, people, prov,
    loc: new WorkLocationUseCases(locations, devices, people, audit, clock),
    bio: new BiometricUseCases(prov, devices, locations, people, staff, audit, clock),
  };
}

describe('work locations', () => {
  it('creates, counts machines and people, and refuses duplicate names', async () => {
    const t = setup();
    const f = await t.loc.create('a', { name: 'Factory', state: null, address: null, active: true });
    await expect(t.loc.create('a', { name: 'factory', state: null, address: null, active: true })).rejects.toBeInstanceOf(AppError);
    await t.bio.sync('a');
    await t.bio.assign('a', 'd1', { locationId: f.id });
    await t.bio.setForEmployee('a', 'u1', { locationId: f.id });
    const [l] = await t.loc.list();
    expect(l).toMatchObject({ employeeCount: 1 });
  });
  it('will not switch off a location people still work at', async () => {
    const t = setup();
    const f = await t.loc.create('a', { name: 'Office', state: null, address: null, active: true });
    await t.bio.setForEmployee('a', 'u1', { locationId: f.id });
    await expect(t.loc.update('a', f.id, { name: 'Office', state: null, address: null, active: false })).rejects.toBeInstanceOf(AppError);
  });
  it('deletes an empty location', async () => {
    const t = setup();
    const f = await t.loc.create('a', { name: 'Old', state: null, address: null, active: true });
    await t.loc.remove('a', f.id);
    expect(await t.loc.list()).toHaveLength(0);
  });
  it('will not delete a location with people', async () => {
    const t = setup();
    const f = await t.loc.create('a', { name: 'Office', state: null, address: null, active: true });
    await t.bio.setForEmployee('a', 'u1', { locationId: f.id });
    await expect(t.loc.remove('a', f.id)).rejects.toThrow(/Move them first/);
  });
  it('will not delete a location with machines', async () => {
    const t = setup();
    const f = await t.loc.create('a', { name: 'Factory', state: null, address: null, active: true });
    await t.bio.sync('a');
    await t.bio.assign('a', 'd1', { locationId: f.id });
    await expect(t.loc.remove('a', f.id)).rejects.toThrow(/Move its machines first/);
  });
  it('says so when the location is missing', async () => {
    await expect(setup().loc.remove('a', 'nope')).rejects.toThrow(/No such location/);
  });
});

describe('biometric machines', () => {
  it('sync adds new machines, refreshes known ones and counts who is on each', async () => {
    const t = setup();
    expect(await t.bio.sync('a')).toEqual({ found: 2, added: 2 });
    expect(await t.bio.sync('a')).toEqual({ found: 2, added: 0 });
    const list = await t.bio.listDevices();
    expect(list.find((d) => d.serial === 'A1')).toMatchObject({ status: 'ONLINE', enrolledCount: 1 });
    expect(list.find((d) => d.serial === 'B2')?.status).toBe('UNKNOWN');
  });
});

describe('putting a person on a machine', () => {
  it('links them at the provider, enrols, and stores the machine ID and place', async () => {
    const t = setup('added');
    const f = await t.loc.create('a', { name: 'Factory', state: null, address: null, active: true });
    await t.bio.sync('a');
    await t.bio.assign('a', 'd1', { locationId: f.id });
    const r = await t.bio.enrol('a', 'u1', 'd1');
    expect(r.result).toBe('added');
    expect(r.biometric).toMatchObject({ biometricId: '12', linked: true, locationName: 'Factory', deviceName: 'Factory' });
    await t.bio.enrol('a', 'u1', 'd1');
    expect(t.prov.created).toBe(1); // linked once, not each time
  });
  it('manual_add_needed keeps the ID to type on the machine; failed stores nothing', async () => {
    const m = setup('manual_add_needed');
    await m.bio.sync('a');
    const r = await m.bio.enrol('a', 'u1', 'd1');
    expect(r.message).toContain('by hand');
    expect(r.biometric.biometricId).toBe('12');
    const f = setup('failed');
    await f.bio.sync('a');
    const r2 = await f.bio.enrol('a', 'u1', 'd1');
    expect(r2.biometric.biometricId).toBeNull();
    expect(r2.message).toContain('Try again');
  });
  it('needs a mobile number, and a real person and machine', async () => {
    const t = setup();
    await t.bio.sync('a');
    await expect(t.bio.enrol('a', 'u2', 'd1')).rejects.toBeInstanceOf(AppError);
    await expect(t.bio.enrol('a', 'nobody', 'd1')).rejects.toBeInstanceOf(AppError);
    await expect(t.bio.enrol('a', 'u1', 'nope')).rejects.toBeInstanceOf(AppError);
  });
  it('a typed-in ID cannot belong to two people on the same machine', async () => {
    const t = setup();
    await t.bio.setForEmployee('a', 'u1', { biometricId: '5' });
    const staff2 = new BiometricUseCases(t.prov, t.devices, t.locations, t.people, { async all() { return []; }, async one() { return { id: 'u9', name: 'B' } as never; } }, audit, clock);
    await expect(staff2.setForEmployee('a', 'u9', { biometricId: '5' })).rejects.toBeInstanceOf(AppError);
  });
});

describe('linking someone already at the service', () => {
  it('stores their machine ID without writing to the service', async () => {
    const t = setup();
    await t.bio.sync('a');
    const r = await t.bio.link('a', 'u1', { providerStaffId: 's1', deviceId: null });
    expect(r).toMatchObject({ linked: true, biometricId: '7', deviceId: 'd1' });
    expect(t.prov.created).toBe(0);
    expect(t.prov.enrolled).toEqual([]);
    expect(await t.bio.unlink('a', 'u1')).toMatchObject({ linked: false, biometricId: null });
  });
  it('refuses an unknown person, or one already linked to someone else', async () => {
    const t = setup();
    await expect(t.bio.link('a', 'u1', { providerStaffId: 'zz', deviceId: null })).rejects.toBeInstanceOf(AppError);
    await t.bio.link('a', 'u1', { providerStaffId: 's1', deviceId: null });
    await expect(t.bio.link('a', 'u2', { providerStaffId: 's1', deviceId: null })).rejects.toBeInstanceOf(AppError);
  });
  it('lists everyone on a machine, linked or not, with where each punch was made', async () => {
    const t = setup();
    await t.bio.sync('a');
    t.prov.listPunches = async () => [
      { providerStaffId: 's1', at: NOW, kind: 'IN', deviceSerial: 'A1' },
      { providerStaffId: 's2', at: NOW, kind: 'IN', deviceSerial: null },
    ];
    const r = await t.bio.devicePeople('d1');
    expect(r.people).toMatchObject([{ name: 'Amit', userId: null, biometricId: '7', punches: [{ source: 'THIS_MACHINE' }] }]);
    expect(r.appOnly).toMatchObject([{ name: 'Bina', punches: [{ source: 'APP' }] }]);
  });
});
