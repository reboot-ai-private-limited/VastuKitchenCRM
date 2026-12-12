import type { DepartmentDto, SaveDepartmentBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { DepartmentRepositoryPort, EmployeeProfileRepositoryPort, HrAuditPort } from '../../domain/ports.js';

export class DepartmentUseCases {
  constructor(
    private readonly departments: DepartmentRepositoryPort,
    private readonly profiles: EmployeeProfileRepositoryPort,
    private readonly audit: HrAuditPort,
    private readonly clock: { now(): Date },
  ) {}

  async list(): Promise<DepartmentDto[]> {
    const [all, profiles] = await Promise.all([this.departments.list(), this.profiles.all()]);
    return all.map((d) => ({ ...d, employeeCount: profiles.filter((p) => p.departmentId === d.id).length }));
  }

  private async clash(name: string, exceptId: string | null) {
    const same = (await this.departments.list()).find((d) => d.name.toLowerCase() === name.toLowerCase() && d.id !== exceptId);
    if (same) throw AppError.conflict(`There is already a department called ${same.name}.`);
  }

  private async one(id: string): Promise<DepartmentDto> {
    const d = (await this.list()).find((x) => x.id === id);
    if (!d) throw AppError.notFound('No such department.');
    return d;
  }

  /** A role starts in one department only: giving it to this one takes it from the others. */
  private async takeRoles(roles: string[], exceptId: string) {
    if (roles.length === 0) return;
    for (const d of await this.departments.list()) {
      if (d.id !== exceptId && d.roles.some((r) => roles.includes(r)))
        await this.departments.update(d.id, { roles: d.roles.filter((r) => !roles.includes(r)) });
    }
  }

  async create(actorId: string, input: SaveDepartmentBodyDto): Promise<DepartmentDto> {
    await this.clash(input.name, null);
    const d = await this.departments.create(input);
    await this.takeRoles(input.roles, d.id);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'department', entityId: d.id, action: 'CREATED', before: null, after: { name: d.name }, note: null });
    return this.one(d.id);
  }

  async update(actorId: string, id: string, input: SaveDepartmentBodyDto): Promise<DepartmentDto> {
    const current = await this.departments.find(id);
    if (!current) throw AppError.notFound('No such department.');
    await this.clash(input.name, id);
    if (!input.active) {
      const inUse = (await this.one(id)).employeeCount;
      if (inUse > 0) throw AppError.conflict(`${inUse} people are in ${current.name}. Move them first.`);
    }
    await this.departments.update(id, input);
    await this.takeRoles(input.roles, id);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'department', entityId: id, action: 'UPDATED', before: { name: current.name }, after: { name: input.name }, note: null });
    return this.one(id);
  }

  async remove(actorId: string, id: string): Promise<void> {
    const current = await this.departments.find(id);
    if (!current) throw AppError.notFound('No such department.');
    const inUse = (await this.one(id)).employeeCount;
    if (inUse > 0) throw AppError.conflict(`${inUse} people are in ${current.name}. Move them first.`);
    await this.departments.remove(id);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'department', entityId: id, action: 'DELETED', before: { name: current.name }, after: null, note: null });
  }
}
