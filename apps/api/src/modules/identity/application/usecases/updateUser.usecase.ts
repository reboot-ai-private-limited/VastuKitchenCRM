import { roleLabel, type UpdateUserBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { SessionRepositoryPort } from '../../domain/session.repository.port.js';
import type { User } from '../../domain/user.entity.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import { canAssignRole, canManageUser, canSetLead } from '../../domain/userManagement.policy.js';
import { managerOf, type ActingUser } from '../services/manager.js';
import { checkWeeklyOff } from '../services/weeklyOffRule.js';

export class UpdateUserUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly sessions: SessionRepositoryPort,
    private readonly events?: Pick<import('@/shared/events/appEvents.js').EventBus, 'emit'>,
  ) {}

  async execute(
    actor: ActingUser & { id: string },
    targetId: string,
    input: UpdateUserBodyDto,
  ): Promise<User> {
    const target = await this.users.findById(targetId);
    if (!target) throw AppError.notFound('User not found.');
    const manager = await managerOf(this.users, actor);
    if (!canManageUser(manager, target.role)) throw AppError.forbidden();
    if (input.detailsOpen !== undefined) {
      if (actor.role !== 'ADMIN' || target.role === 'CUSTOMER') throw AppError.forbidden();
      if (target.onboarding || !target.attendanceType || Object.keys(input).length !== 1)
        throw AppError.badRequest('Reopen or close a completed employee profile separately.');
      const result = await this.users.setDetailsOpen(targetId, input.detailsOpen, actor.id);
      if (!result) throw AppError.conflict('Profile status changed. Refresh and try again.');
      return result;
    }
    if (target.onboarding === 'DRAFT' && input.active === true)
      throw AppError.badRequest('Finish onboarding to make this person active.');

    // Nobody can demote or deactivate themselves — keeps at least the acting admin in place.
    if (
      actor.id === target.id &&
      (input.role !== undefined || input.active === false || input.isLead === false)
    ) {
      throw AppError.forbidden('You cannot change your own role or deactivate yourself.');
    }
    if (input.role !== undefined && !canAssignRole(manager, input.role)) {
      throw AppError.forbidden('You cannot give an account this role.');
    }
    if (input.isLead !== undefined && !canSetLead(manager, input.role ?? target.role)) {
      throw AppError.forbidden('Only a Super admin can change Super admin access.');
    }

    const patch: Parameters<UserRepositoryPort['update']>[1] = {};
    if (input.permissionOverrides !== undefined) {
      if (actor.role !== 'ADMIN' || actor.id === target.id ||
          [target.role, input.role].some((role) => role === 'ADMIN' || role === 'WORKER' || role === 'CUSTOMER'))
        throw AppError.forbidden('Individual permissions are for ordinary staff only.');
      patch.permissionOverrides = input.permissionOverrides;
    }
    if (input.name !== undefined) patch.name = input.name;
    if (input.active !== undefined && manager.role !== 'ADMIN') throw AppError.forbidden();
    if (input.role !== undefined) {
      if (input.role !== target.role) {
        patch.role = input.role;
        patch.permissionOverrides = input.permissionOverrides ?? {};
        patch.isLead = input.isLead ?? false;
      }
      if (target.rolePending) patch.rolePending = false;
    }
    if (input.isLead !== undefined) patch.isLead = input.isLead;
    if (input.attendanceType !== undefined) patch.attendanceType = input.attendanceType;
    if (input.fixedSalary !== undefined) patch.fixedSalary = input.fixedSalary;
    if (input.employmentType !== undefined) {
      patch.employmentType = input.employmentType;
      if (input.employmentType === 'SALARIED') patch.payBasis = null;
      else if (input.payBasis === undefined && target.payBasis === null) patch.payBasis = 'DAILY';
    }
    if (input.payBasis !== undefined) patch.payBasis = input.payBasis;
    if (input.dailyRate !== undefined) patch.dailyRate = input.dailyRate;
    if (input.weeklyOff !== undefined) patch.weeklyOff = checkWeeklyOff(input.weeklyOff);
    if (input.active !== undefined) patch.active = input.active;

    const expected = target.customDesignation ?? null;
    const title = input.customDesignation;
    const titleChange = title !== undefined && title !== expected
      ? { expected, role: target.role, before: expected ?? roleLabel(target.role),
          after: title ?? roleLabel(input.role ?? target.role), byId: actor.id }
      : undefined;
    if (titleChange) patch.customDesignation = title ?? null;
    const titleOnly = Object.keys(input).every((key) => key === 'customDesignation');
    if (titleOnly && !titleChange) return target;

    if (!titleOnly && (input.role ?? target.role) === 'WORKER') {
      if (input.isLead) throw AppError.badRequest('Workers cannot be team leads.');
      patch.attendanceType = 'BIOMETRIC';
      patch.employmentType = 'CONTRACTUAL';
      patch.payBasis = input.payBasis ?? target.payBasis ?? 'DAILY';
      patch.isLead = false;
      patch.passwordHash = null;
    }
    const previous = { role: target.role, isLead: target.isLead };
    const transfer = input.role && input.role !== previous.role
      ? { expectedRole: previous.role, byId: actor.id } : undefined;
    const updated = transfer
      ? await this.users.update(targetId, patch, titleChange, transfer)
      : await this.users.update(targetId, patch, titleChange);
    if (!updated) throw AppError.notFound('User not found.');
    // Authentication also checks the current role and the role change timestamp.
    if (input.active === false || input.role !== undefined || input.isLead !== undefined)
      await this.sessions.revokeAllForUser(targetId);
    if (updated.active && updated.role !== 'CUSTOMER' &&
        (previous.role !== updated.role || previous.isLead !== updated.isLead)) {
      const label = (user: Pick<User, 'role' | 'isLead'>) => user.role === 'ADMIN' && user.isLead
        ? 'Super admin'
        : roleLabel(user.role) + (user.isLead ? ' (team lead)' : '');
      this.events?.emit('employee.roleChanged', {
        userId: targetId, before: label(previous), after: label(updated),
      });
    }
    return updated;
  }
}
