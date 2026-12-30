import type { ChangeEmployeePhoneDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { SessionRepositoryPort } from '../../domain/session.repository.port.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import { canManageUser } from '../../domain/userManagement.policy.js';
import { managerOf, type ActingUser } from '../services/manager.js';
import { findPhoneOwner, phoneTakenError } from '../services/phoneOwner.js';

export class ChangeEmployeePhoneUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly sessions: SessionRepositoryPort,
    private readonly hasExited: (id: string) => Promise<boolean>,
  ) {}

  async execute(actor: ActingUser & { id: string }, id: string, input: ChangeEmployeePhoneDto) {
    if (actor.role !== 'ADMIN') throw AppError.forbidden();
    const target = await this.users.findById(id);
    if (!target || target.role === 'CUSTOMER' || target.onboarding)
      throw AppError.notFound('Onboarded employee not found.');
    if (!canManageUser(await managerOf(this.users, actor), target.role))
      throw AppError.forbidden('Only a Super admin can change an admin login.');
    if (target.phone !== input.previousPhone)
      throw AppError.conflict('Mobile number changed. Reload the employee and try again.');
    if ((input.phone ?? '') === target.phone)
      throw AppError.badRequest('Enter a different number.');
    if (input.phone === null) {
      if (!(await this.hasExited(id)))
        throw AppError.conflict(
          'Only an exited employee can release a number without a replacement.',
        );
    } else {
      const owner = await findPhoneOwner(this.users, input.phone);
      if (owner) throw phoneTakenError(owner);
    }
    if (!(await this.users.changeEmployeePhone(target, input.phone, actor.id, new Date())))
      throw AppError.conflict('Employee changed. Reload and try again.');
    await this.sessions.revokeAllForUser(id);
  }
}
