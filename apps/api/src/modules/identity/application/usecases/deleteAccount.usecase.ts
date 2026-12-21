import { AppError } from '@/shared/errors/AppError.js';
import type { SignInRepositoryPort } from '../../domain/signIn.js';
import type { SessionRepositoryPort } from '../../domain/session.repository.port.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import { canManageUser } from '../../domain/userManagement.policy.js';
import { managerOf, type ActingUser } from '../services/manager.js';

/**
 * Deletes a login-only account made by mistake. Employees (anyone with an attendance type) or
 * people still being onboarded are never deleted here: their history stays and they are
 * deactivated instead. Deleting an Admin needs a Super admin, and you cannot delete yourself, so
 * a Super admin always remains.
 */
export class DeleteAccountUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly sessions: SessionRepositoryPort,
    private readonly signIns: SignInRepositoryPort | null = null,
  ) {}

  async execute(actor: ActingUser & { id: string }, targetId: string): Promise<void> {
    const target = await this.users.findById(targetId);
    if (!target) throw AppError.notFound('User not found.');
    const manager = await managerOf(this.users, actor);
    if (manager.role !== 'ADMIN' || !canManageUser(manager, target.role)) {
      throw AppError.forbidden('Only an Admin can delete accounts.');
    }
    if (actor.id === target.id) throw AppError.forbidden('You cannot delete your own account.');
    if (target.attendanceType !== null || target.onboarding === 'DRAFT') {
      throw AppError.badRequest(
        'Only login-only accounts can be deleted. Deactivate an employee instead.',
      );
    }
    await this.sessions.revokeAllForUser(targetId);
    await this.users.remove(targetId);
    await this.signIns?.removeForUser(targetId);
  }
}
