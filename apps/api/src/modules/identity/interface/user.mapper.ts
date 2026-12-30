import { roleLabel, type RoleName, type UserDto } from '@vastu/contracts';
import type { User } from '../domain/user.entity.js';

/** Roles that may see salary figures (ADR-0009). Everyone else gets the user without `fixedSalary`. */
const SALARY_VISIBLE_TO: readonly RoleName[] = ['ADMIN', 'HR'];

export function toUserDto(user: User, viewerRole: RoleName): UserDto {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    role: user.role,
    isLead: user.isLead,
    ...(viewerRole === 'ADMIN' && { permissionOverrides: user.permissionOverrides ?? {} }),
    detailsOpen: user.detailsOpen ?? false,
    rolePending: user.rolePending ?? false,
    customDesignation: user.customDesignation ?? null,
    designation: user.customDesignation ?? roleLabel(user.role),
    attendanceType: user.attendanceType,
    ...(SALARY_VISIBLE_TO.includes(viewerRole)
      ? { fixedSalary: user.fixedSalary, dailyRate: user.dailyRate }
      : {}),
    employmentType: user.employmentType,
    payBasis: user.payBasis,
    weeklyOff: user.weeklyOff,
    active: user.active,
    onboarding: user.onboarding,
    canLogin: user.passwordHash !== null,
    createdAt: user.createdAt.toISOString(),
  };
}
