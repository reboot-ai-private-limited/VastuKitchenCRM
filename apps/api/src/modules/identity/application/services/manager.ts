import type { RoleName } from '@vastu/contracts';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import type { Manager } from '../../domain/userManagement.policy.js';

export interface ActingUser {
  role: RoleName;
  isLead: boolean;
}

/**
 * Turns the caller into a policy `Manager`. An ADMIN with the lead flag is Super admin; while no
 * active Super admin exists every Admin counts as one, so existing installs keep working.
 */
export async function managerOf(users: UserRepositoryPort, actor: ActingUser): Promise<Manager> {
  if (actor.role !== 'ADMIN') return { role: actor.role, isSuper: false };
  if (actor.isLead) return { role: actor.role, isSuper: true };
  return { role: actor.role, isSuper: !(await users.hasActiveSuperAdmin()) };
}
