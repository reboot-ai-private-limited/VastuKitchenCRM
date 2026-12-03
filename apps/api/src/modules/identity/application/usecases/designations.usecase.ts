import type { ApplyDesignationRoleResultDto, StaffRole, UpdateDesignationBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { Designation, DesignationView } from '../../domain/designation.entity.js';
import type { DesignationRepositoryPort } from '../../domain/designation.repository.port.js';
import type { SessionRepositoryPort } from '../../domain/session.repository.port.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import { canAssignRole, canManageUser } from '../../domain/userManagement.policy.js';
import { managerOf, type ActingUser } from '../services/manager.js';

/** How many (non-draft) staff hold each designation, by lower-cased name. */
async function headcount(users: UserRepositoryPort): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const u of await users.findStaff()) {
    if (!u.designation) continue;
    const k = u.designation.toLowerCase();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
}

const view = (d: Designation, counts: Map<string, number>): DesignationView => ({ ...d, people: counts.get(d.name.toLowerCase()) ?? 0 });

/** The role a designation carries must be one the caller may hand out. */
async function checkRole(users: UserRepositoryPort, actor: ActingUser | undefined, role: StaffRole | null | undefined): Promise<void> {
  if (role === undefined || role === null) return;
  if (!actor || !canAssignRole(await managerOf(users, actor), role)) throw AppError.forbidden('You cannot give this access to a designation.');
}

export class ListDesignationsUseCase {
  constructor(
    private readonly designations: DesignationRepositoryPort,
    private readonly users: UserRepositoryPort,
  ) {}

  async execute(includeInactive: boolean): Promise<DesignationView[]> {
    const [list, counts] = await Promise.all([this.designations.list(includeInactive), headcount(this.users)]);
    return list.map((d) => view(d, counts));
  }
}

export class CreateDesignationUseCase {
  constructor(
    private readonly designations: DesignationRepositoryPort,
    private readonly users: UserRepositoryPort,
  ) {}

  async execute(name: string, role: StaffRole | null | undefined, actor?: ActingUser): Promise<DesignationView> {
    // A designation without access would leave its people with no role to follow.
    if (!role) throw AppError.badRequest('Choose the app access for this designation.');
    await checkRole(this.users, actor, role);
    return view(await this.designations.create(name, role), new Map());
  }
}

/**
 * Rename, (de)activate and/or set the access it carries. Users hold a COPY of the designation
 * text, so a rename also rewrites it on every user that has the old text. Deactivating only hides
 * the entry from the dropdown. Changing the access applies to people chosen from now on; the
 * people already in it keep theirs until `ApplyDesignationRoleUseCase` is asked.
 */
export class UpdateDesignationUseCase {
  constructor(
    private readonly designations: DesignationRepositoryPort,
    private readonly users: UserRepositoryPort,
  ) {}

  async execute(id: string, input: UpdateDesignationBodyDto, actor?: ActingUser): Promise<DesignationView> {
    const current = await this.designations.findById(id);
    if (!current) throw AppError.notFound('Designation not found.');
    await checkRole(this.users, actor, input.role);

    // Captured now: the repository may hand back a live object that the update below mutates.
    const oldName = current.name;
    const patch: { name?: string; active?: boolean; role?: StaffRole | null } = {};
    if (input.active !== undefined) patch.active = input.active;
    if (input.role !== undefined) patch.role = input.role;
    if (input.name !== undefined && input.name !== current.name) {
      const clash = await this.designations.findByName(input.name);
      if (clash && clash.id !== id) throw AppError.conflict('That designation already exists.');
      patch.name = input.name;
    }

    const updated = await this.designations.update(id, patch);
    if (!updated) throw AppError.notFound('Designation not found.');
    if (patch.name !== undefined) await this.users.renameDesignation(oldName, patch.name);
    return view(updated, await headcount(this.users));
  }
}

/** Gives everyone who holds the designation its access. Skips anyone the caller may not manage. */
export class ApplyDesignationRoleUseCase {
  constructor(
    private readonly designations: DesignationRepositoryPort,
    private readonly users: UserRepositoryPort,
    private readonly sessions: SessionRepositoryPort,
  ) {}

  async execute(actor: ActingUser, id: string): Promise<ApplyDesignationRoleResultDto> {
    const d = await this.designations.findById(id);
    if (!d) throw AppError.notFound('Designation not found.');
    if (!d.role) throw AppError.badRequest('Choose the access for this designation first.');
    const manager = await managerOf(this.users, actor);
    if (!canAssignRole(manager, d.role)) throw AppError.forbidden('You cannot give this access.');
    let changed = 0;
    let skipped = 0;
    for (const u of await this.users.findStaff()) {
      if (u.designation?.toLowerCase() !== d.name.toLowerCase() || u.role === d.role) continue;
      if (!canManageUser(manager, u.role)) {
        skipped++;
        continue;
      }
      await this.users.update(u.id, { role: d.role });
      // A re-roled account signs in again, so its permissions are the new ones.
      await this.sessions.revokeAllForUser(u.id);
      changed++;
    }
    return { changed, skipped };
  }
}
