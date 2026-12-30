import type { CreateAccountBodyDto, CreateDraftBodyDto, CreateUserBodyDto } from '@vastu/contracts';
import { findPhoneOwner, phoneTakenError } from '../services/phoneOwner.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { PasswordHasherPort } from '../../domain/passwordHasher.port.js';
import type { User } from '../../domain/user.entity.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import { canAssignRole, canCreateAccount, canSetLead } from '../../domain/userManagement.policy.js';
import { managerOf, type ActingUser } from '../services/manager.js';
import { checkWeeklyOff } from '../services/weeklyOffRule.js';

export class CreateUserUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly hasher: PasswordHasherPort,
  ) {}

  /**
   * Step 1 of onboarding. The rest (role, pay) is filled in later; until then the
   * person is inactive, cannot log in and is left out of every roster. The role is a placeholder
   * with the fewest rights; the real role is chosen in step 3.
   */
  async draft(actor: ActingUser, input: CreateDraftBodyDto): Promise<User> {
    const manager = await managerOf(this.users, actor);
    if (manager.role !== 'ADMIN' && manager.role !== 'HR') throw AppError.forbidden();
    const owner = await findPhoneOwner(this.users, input.phone);
    if (owner) throw phoneTakenError(owner);
    return this.users.create({
      name: input.name,
      phone: input.phone,
      role: 'OFFICE',
      attendanceType: 'GPS',
      fixedSalary: 0,
      passwordHash: null,
      active: false,
      onboarding: 'DRAFT',
      rolePending: true,
    });
  }

  /**
   * A login-only account. Admin-only. `attendanceType: null` is what keeps it out of attendance,
   * payroll and salary, which all skip people without one.
   */
  async account(actor: ActingUser, input: CreateAccountBodyDto): Promise<User> {
    const manager = await managerOf(this.users, actor);
    if (!canCreateAccount(manager)) {
      throw AppError.forbidden('Only an Admin can create login accounts.');
    }
    if (!canAssignRole(manager, input.role)) {
      throw AppError.forbidden('Only a Super admin can create another Admin.');
    }
    if (input.isLead && !canSetLead(manager, input.role)) {
      throw AppError.forbidden('Only a Super admin can make another Super admin.');
    }
    const owner = await findPhoneOwner(this.users, input.phone);
    if (owner) throw phoneTakenError(owner);
    return this.users.create({
      name: input.name,
      phone: input.phone,
      role: input.role,
      isLead: input.isLead,
      attendanceType: null,
      fixedSalary: 0,
      passwordHash: await this.hasher.hash(input.password),
      active: true,
    });
  }

  async execute(actor: ActingUser, input: CreateUserBodyDto): Promise<User> {
    const manager = await managerOf(this.users, actor);
    if (input.role === 'WORKER' && (input.password || input.isLead))
      throw AppError.badRequest('Workers cannot have a login or team lead access.');
    if (!canAssignRole(manager, input.role)) {
      throw AppError.forbidden('You cannot create an account with this role.');
    }
    if (input.isLead && !canSetLead(manager, input.role)) {
      throw AppError.forbidden('Only a Super admin can make another Super admin.');
    }

    const owner = await findPhoneOwner(this.users, input.phone);
    if (owner) throw phoneTakenError(owner);

    return this.users.create({
      name: input.name,
      phone: input.phone,
      role: input.role,
      isLead: input.isLead,
      attendanceType: input.role === 'WORKER' ? 'BIOMETRIC' : input.attendanceType,
      fixedSalary: input.fixedSalary,
      employmentType: input.role === 'WORKER' ? 'CONTRACTUAL' : input.employmentType,
      payBasis: input.role === 'WORKER' || input.employmentType === 'CONTRACTUAL' ? (input.payBasis ?? 'DAILY') : null,
      dailyRate: input.dailyRate,
      weeklyOff: checkWeeklyOff(input.weeklyOff),
      passwordHash: input.password ? await this.hasher.hash(input.password) : null,
      active: true,
    });
  }
}
