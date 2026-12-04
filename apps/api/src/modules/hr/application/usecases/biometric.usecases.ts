import type {
  AssignDeviceBodyDto,
  BiometricDeviceDto,
  BiometricProviderDto,
  EmployeeBiometricDto,
  EnrolResultDto,
  SaveWorkLocationBodyDto,
  SetEmployeeBiometricBodyDto,
  SyncDevicesResultDto,
  WorkLocationDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type {
  BiometricDevice,
  BiometricDeviceRepositoryPort,
  BiometricProviderPort,
  EmployeeBiometric,
  EmployeeBiometricRepositoryPort,
  HrAuditPort,
  StaffDirectoryPort,
  WorkLocationRepositoryPort,
} from '../../domain/ports.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Offices, factories and sites, with how many machines and people each has. */
export class WorkLocationUseCases {
  constructor(
    private readonly locations: WorkLocationRepositoryPort,
    private readonly devices: BiometricDeviceRepositoryPort,
    private readonly people: EmployeeBiometricRepositoryPort,
    private readonly audit: HrAuditPort,
    private readonly clock: { now(): Date },
  ) {}

  async list(): Promise<WorkLocationDto[]> {
    const [locs, devs, folks] = await Promise.all([this.locations.list(), this.devices.list(), this.people.all()]);
    return locs.map((l) => ({
      ...l,
      deviceCount: devs.filter((d) => d.locationId === l.id).length,
      employeeCount: folks.filter((p) => p.locationId === l.id).length,
    }));
  }

  private async clash(name: string, exceptId: string | null) {
    const same = (await this.locations.list()).find((l) => l.name.toLowerCase() === name.toLowerCase() && l.id !== exceptId);
    if (same) throw AppError.conflict(`There is already a location called ${same.name}.`);
  }

  private async one(id: string): Promise<WorkLocationDto> {
    const l = (await this.list()).find((x) => x.id === id);
    if (!l) throw AppError.notFound('No such location.');
    return l;
  }

  async create(actorId: string, input: SaveWorkLocationBodyDto): Promise<WorkLocationDto> {
    await this.clash(input.name, null);
    const l = await this.locations.create(input);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'workLocation', entityId: l.id, action: 'CREATED', before: null, after: { name: l.name }, note: null });
    return this.one(l.id);
  }

  async update(actorId: string, id: string, input: SaveWorkLocationBodyDto): Promise<WorkLocationDto> {
    const current = await this.locations.find(id);
    if (!current) throw AppError.notFound('No such location.');
    await this.clash(input.name, id);
    if (!input.active) {
      const inUse = (await this.one(id)).employeeCount;
      if (inUse > 0) throw AppError.conflict(`${inUse} people still work at ${current.name}. Move them first.`);
    }
    await this.locations.update(id, input);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'workLocation', entityId: id, action: 'UPDATED', before: { name: current.name }, after: { name: input.name }, note: null });
    return this.one(id);
  }
}

/** Biometric machines (read through a provider) and the ID each person has on them. */
export class BiometricUseCases {
  constructor(
    private readonly provider: BiometricProviderPort,
    private readonly devices: BiometricDeviceRepositoryPort,
    private readonly locations: WorkLocationRepositoryPort,
    private readonly people: EmployeeBiometricRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly audit: HrAuditPort,
    private readonly clock: { now(): Date },
  ) {}

  status(): BiometricProviderDto {
    return { provider: this.provider.name, configured: this.provider.configured() };
  }

  private deviceDto(d: BiometricDevice, locName: Map<string, string>): BiometricDeviceDto {
    const age = d.lastActive ? this.clock.now().getTime() - d.lastActive.getTime() : null;
    return {
      id: d.id,
      provider: d.provider,
      serial: d.serial,
      name: d.name,
      model: d.model,
      locationId: d.locationId,
      locationName: d.locationId ? (locName.get(d.locationId) ?? null) : null,
      lastActive: d.lastActive ? d.lastActive.toISOString() : null,
      status: age === null ? 'UNKNOWN' : age <= DAY_MS ? 'ONLINE' : 'STALE',
      enrolledCount: d.enrolledCount,
      syncedAt: d.syncedAt ? d.syncedAt.toISOString() : null,
    };
  }

  private async locationNames() {
    return new Map((await this.locations.list()).map((l) => [l.id, l.name]));
  }

  async listDevices(): Promise<BiometricDeviceDto[]> {
    const names = await this.locationNames();
    return (await this.devices.list()).map((d) => this.deviceDto(d, names));
  }

  /** Reads the machines from the provider: new ones are added, known ones refreshed. */
  async sync(actorId: string): Promise<SyncDevicesResultDto> {
    const found = await this.provider.listDevices();
    const now = this.clock.now();
    let added = 0;
    for (const p of found) {
      let enrolledCount: number | null = null;
      try {
        enrolledCount = (await this.provider.listDeviceStaff(p.serial)).length;
      } catch {
        // A machine that will not answer is still listed; its count stays as it was.
      }
      const known = await this.devices.findBySerial(this.provider.name, p.serial);
      if (known) {
        await this.devices.update(known.id, {
          name: p.name,
          model: p.model,
          lastActive: p.lastActive,
          syncedAt: now,
          ...(enrolledCount !== null ? { enrolledCount } : {}),
        });
      } else {
        await this.devices.create({
          provider: this.provider.name,
          serial: p.serial,
          name: p.name,
          model: p.model,
          locationId: null,
          lastActive: p.lastActive,
          enrolledCount,
          syncedAt: now,
        });
        added++;
      }
    }
    await this.audit.record({ at: now, actorId, entity: 'biometricDevice', entityId: this.provider.name, action: 'SYNCED', before: null, after: { found: found.length, added }, note: null });
    return { found: found.length, added };
  }

  async assign(actorId: string, id: string, input: AssignDeviceBodyDto): Promise<BiometricDeviceDto> {
    const device = await this.devices.find(id);
    if (!device) throw AppError.notFound('No such machine.');
    if (input.locationId && !(await this.locations.find(input.locationId))) throw AppError.badRequest('Choose a location from the list.');
    await this.devices.update(id, { locationId: input.locationId });
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'biometricDevice', entityId: id, action: 'PLACED', before: { locationId: device.locationId }, after: { locationId: input.locationId }, note: null });
    return (await this.listDevices()).find((d) => d.id === id)!;
  }

  // ---- a person ----

  private async dto(userId: string, b: EmployeeBiometric | null): Promise<EmployeeBiometricDto> {
    const [names, devs] = await Promise.all([this.locationNames(), this.devices.list()]);
    const dev = b?.deviceId ? devs.find((d) => d.id === b.deviceId) : undefined;
    return {
      userId,
      locationId: b?.locationId ?? null,
      locationName: b?.locationId ? (names.get(b.locationId) ?? null) : null,
      biometricId: b?.biometricId ?? null,
      deviceId: b?.deviceId ?? null,
      deviceName: dev ? (dev.name ?? dev.serial) : null,
      linked: !!b?.providerStaffId,
      enrolledAt: b?.enrolledAt ? b.enrolledAt.toISOString() : null,
    };
  }

  async forEmployee(userId: string): Promise<EmployeeBiometricDto> {
    return this.dto(userId, await this.people.find(userId));
  }

  private blank(userId: string): EmployeeBiometric {
    return { userId, locationId: null, providerStaffId: null, biometricId: null, deviceId: null, enrolledAt: null };
  }

  async setForEmployee(actorId: string, userId: string, input: SetEmployeeBiometricBodyDto): Promise<EmployeeBiometricDto> {
    if (!(await this.staff.one(userId))) throw AppError.notFound('No such person.');
    const current = (await this.people.find(userId)) ?? this.blank(userId);
    const next = { ...current };
    if (input.locationId !== undefined) {
      if (input.locationId && !(await this.locations.find(input.locationId))) throw AppError.badRequest('Choose a location from the list.');
      next.locationId = input.locationId;
    }
    if (input.biometricId !== undefined) {
      if (input.biometricId) {
        const clash = (await this.people.all()).find((p) => p.biometricId === input.biometricId && p.userId !== userId && (!p.deviceId || p.deviceId === next.deviceId));
        if (clash) throw AppError.conflict(`ID ${input.biometricId} already belongs to someone else.`);
      }
      next.biometricId = input.biometricId;
      if (!input.biometricId) {
        next.deviceId = null;
        next.enrolledAt = null;
      }
    }
    await this.people.save(next);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'employeeBiometric', entityId: userId, action: 'UPDATED', before: { locationId: current.locationId, biometricId: current.biometricId }, after: { locationId: next.locationId, biometricId: next.biometricId }, note: null });
    return this.dto(userId, next);
  }

  /** Puts a person on a machine. They are added at the provider first when they are not there yet. */
  async enrol(actorId: string, userId: string, deviceId: string): Promise<EnrolResultDto> {
    const person = await this.staff.one(userId);
    if (!person) throw AppError.notFound('No such person.');
    const device = await this.devices.find(deviceId);
    if (!device) throw AppError.notFound('No such machine.');
    if (!person.phone) throw AppError.badRequest('This person needs a mobile number before they can be put on a machine.');

    const current = (await this.people.find(userId)) ?? this.blank(userId);
    const providerStaffId =
      current.providerStaffId ??
      (await this.provider.ensureStaff({ name: person.name, phone: person.phone, employeeCode: null }));
    const [entry] = await this.provider.enrol(device.serial, [providerStaffId]);
    const next: EmployeeBiometric = { ...current, providerStaffId, locationId: current.locationId ?? device.locationId };

    let message: string;
    switch (entry?.result) {
      case 'added':
        next.biometricId = entry.biometricId;
        next.deviceId = device.id;
        next.enrolledAt = this.clock.now();
        message = `Added to ${device.name ?? device.serial}. Their ID on the machine is ${entry.biometricId}.`;
        break;
      case 'manual_add_needed':
        next.biometricId = entry.biometricId;
        next.deviceId = device.id;
        message = `This machine cannot take people from here. Add them on the machine by hand with ID ${entry.biometricId}.`;
        break;
      case 'failed':
        message = `${device.name ?? device.serial} did not accept them (it may be offline). Try again in a moment.`;
        break;
      default:
        message = 'Nothing was changed. Try again.';
    }
    await this.people.save(next);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'employeeBiometric', entityId: userId, action: 'ENROLLED', before: null, after: { serial: device.serial, result: entry?.result ?? 'not_attempted' }, note: null });
    return { result: entry?.result ?? 'not_attempted', message, biometric: await this.dto(userId, next) };
  }
}
