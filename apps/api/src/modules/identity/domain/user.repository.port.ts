import type { RoleName } from '@vastu/contracts';
import type { NewUser, User, UserListFilter } from './user.entity.js';

export interface UserRepositoryPort {
  findById(id: string): Promise<User | null>;
  findByPhone(phone: string): Promise<User | null>;
  findByIds(ids: string[]): Promise<User[]>;
  /** Throws `AppError.conflict` if the phone is already taken. */
  create(user: NewUser): Promise<User>;
  update(
    id: string,
    patch: Partial<Omit<User, 'id' | 'createdAt' | 'phone'>>,
    titleChange?: { expected: string | null; role: RoleName; before: string; after: string; byId: string },
    transfer?: { expectedRole: RoleName; byId: string },
  ): Promise<User | null>;
  setDetailsOpen(id: string, open: boolean, byId: string): Promise<User | null>;
  /** Changes the phone (login key). Throws `AppError.conflict` if someone else has it. */
  changeEmployeePhone(target: User, phone: string | null, byId: string, at: Date): Promise<boolean>;
  updatePhone(id: string, phone: string): Promise<User | null>;
  list(filter: UserListFilter): Promise<{ items: User[]; total: number }>;
  /** Everyone except customers (staff, active or not), for HR's attendance and salary. */
  findStaff(): Promise<User[]>;
  /** People HR is still onboarding. */
  findDrafts(): Promise<User[]>;
  /** Deletes a user (drafts only, by the caller's rule). */
  remove(id: string): Promise<boolean>;
  hasActiveAdmin(): Promise<boolean>;
  /** Is there an active ADMIN with the lead flag (a Super admin)? */
  hasActiveSuperAdmin(): Promise<boolean>;
  /** Ids of active users with this role (e.g. every active Admin, for alerts that need someone). */
  findActiveIdsByRole(role: RoleName): Promise<string[]>;
}
