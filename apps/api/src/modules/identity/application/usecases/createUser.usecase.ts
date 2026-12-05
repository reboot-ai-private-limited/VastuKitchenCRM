import type { CreateAccountBodyDto, CreateDraftBodyDto, CreateUserBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { DesignationRepositoryPort } from '../../domain/designation.repository.port.js';
import type { PasswordHasherPort } from '../../domain/passwordHasher.port.js';
import type { User } from '../../domain/user.entity.js';
import type { UserRepositoryPort } from '../../domain/user.repository.port.js';
import { canAssignRole, canCreateAccount, canSetLead } from '../../domain/userManagement.policy.js';
import { managerOf, type ActingUser } from '../services/manager.js';
import { checkWeeklyOff } from '../services/weeklyOffRule.js';

export class CreateUserUseCase {
  constructor(
    private readonly users: UserRepositoryPort,
    private readonly designations: DesignationRepositoryPort,
    private readonly hasher: PasswordHasherPort,
  ) {}

  /**
   * Step 1 of onboarding. The rest (role, designation, pay) is filled in later; until then the
   * person is inactive, cannot log in and is left out of every roster. The role is a placeholder
   * with the fewest rights; finishing needs a designation, which is chosen together with the role.
   */
  async draft(actor: ActingUser, input: CreateDraftBodyDto): Promise<User> {
    const manager = await managerOf(this.users, actor);
    if (!canAssignRole(manager, 'OFFICE')) throw AppError.forbidden();
    if (await this.users.findByPhone(input.phone)) {
      throw AppError.conflict('A user with this phone number already exists.');
    }
    return this.users.create({
      name: input.name,
      phone: input.phone,
      role: 'OFFICE',
      designation: null,
      attendanceType: 'GPS',
      fixedSalary: 0,
      passwordHash: null,
      active: false,
      onboarding: 'DRAFT',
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
    if (await this.users.findByPhone(input.phone)) {
      throw AppError.conflict('A user with this phone number already exists.');
    }
    return this.users.create({
      name: input.name,
      phone: input.phone,
      role: input.role,
      isLead: input.isLead,
      designation: null,
      attendanceType: null,
      fixedSalary: 0,
      passwordHash: await this.hasher.hash(input.password),
      active: true,
    });
  }

  async execute(actor: ActingUser, input: CreateUserBodyDto): Promise<User> {
    const manager = await managerOf(this.users, actor);
    if (!canAssignRole(manager, input.role)) {
      throw AppError.forbidden('You cannot create an account with this role.');
    }
    if (input.isLead && !canSetLead(manager, input.role)) {
      throw AppError.forbidden('Only a Super admin can make another Super admin.');
    }

    const designation = await this.designations.findByName(input.designation);
    if (!designation || !designation.active) {
      throw AppError.badRequest('Choose a designation from the list.', [
        { path: ['designation'], message: 'Unknown or inactive designation' },
      ]);
    }
    if (await this.users.findByPhone(input.phone)) {
      throw AppError.conflict('A user with this phone number already exists.');
    }

    return this.users.create({
      name: input.name,
      phone: input.phone,
      role: input.role,
      isLead: input.isLead,
      // The master list's own spelling, so casing stays consistent across users.
      designation: designation.name,
      attendanceType: input.attendanceType,
      fixedSalary: input.fixedSalary,
      employmentType: input.employmentType,
      payBasis: input.employmentType === 'CONTRACTUAL' ? (input.payBasis ?? 'DAILY') : null,
      dailyRate: input.dailyRate,
      weeklyOff: checkWeeklyOff(input.weeklyOff),
      passwordHash: input.password ? await this.hasher.hash(input.password) : null,
      active: true,
    });
  }
}
