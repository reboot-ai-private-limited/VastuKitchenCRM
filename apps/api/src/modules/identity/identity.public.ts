import type {
  CreateDraftBodyDto,
  ListUsersQueryDto,
  PaginatedDto,
  RoleName,
  UpdateUserBodyDto,
  UserDto,
} from '@vastu/contracts';
import type { DraftMember, StaffMember, UserSummary } from './domain/user.entity.js';

export type { DraftMember, StaffMember, UserSummary } from './domain/user.entity.js';

export interface CustomerAccount {
  id: string;
  name: string;
  phone: string;
  createdAt: Date;
}

export interface CreatedCustomerInvite {
  token: string;
  url: string;
  expiresAt: Date;
}

/** The only thing another module may import from `identity/`. */
export interface IdentityPublicContract {
  /** Names/roles for ids (assignee dropdowns, feed authors). Unknown ids are simply absent. */
  getPermissionOverrides(id: string): Promise<import('@vastu/contracts').PermissionOverrides>;
  getUserSummaries(ids: string[]): Promise<UserSummary[]>;
  /** Every staff member (not customers), active or not: the roster for attendance and salary. */
  detailsHistory(userId: string): Promise<{ open: boolean; byId: string; at: Date }[]>;
  designationHistory(userId: string): Promise<{ before: string; after: string; byId: string; at: Date }[]>;
  getStaff(): Promise<StaffMember[]>;
  /** HR's final settlement: switches a staff member's login off (and signs them out), or back on. */
  setStaffActive(userId: string, active: boolean): Promise<void>;
  /** People HR is still onboarding (not in `getStaff`). */
  getDrafts(): Promise<DraftMember[]>;
  /** Makes a draft a normal, active person. False when they are not a draft. */
  finishOnboarding(userId: string): Promise<boolean>;
  /** Deletes a draft. False when they are not a draft (a real person is never deleted this way). */
  discardDraft(userId: string): Promise<boolean>;
  /** Changes a draft's phone. False when they are not a draft. Throws a conflict if the number is taken. */
  setDraftPhone(userId: string, phone: string): Promise<boolean>;
  /** Primary and login numbers of the customers with one of these ids, or holding one of these numbers. */
  getCustomerNumbers(query: {
    ids?: string[] | undefined;
    phones?: string[] | undefined;
  }): Promise<Array<{ id: string; phones: string[] }>>;
  /** Customer accounts (with or without a lead), newest first, by name or number. */
  listCustomerAccounts(query: { search?: string; ids?: string[]; page: number; pageSize: number }): Promise<{ items: CustomerAccount[]; total: number }>;
  findCustomerAccount(id: string): Promise<CustomerAccount | null>;
  /** Deletes a customer account. False when it is not a customer (staff are never deleted this way). */
  deleteCustomerAccount(userId: string): Promise<boolean>;
  /** Every active Admin: the fallback recipient when an alert has no one else to go to. */
  getActiveAdminIds(): Promise<string[]>;
  /** Active ADMIN matching `phone` (normalized across +91 / +975 / +977), or null for everyone else. */
  findActiveAdminByPhone(
    phone: string,
  ): Promise<{ id: string; name: string; isLead: boolean } | null>;
  /** Active Super admins; while there is none, every active Admin (as `managerOf` treats them). */
  getSuperAdmins(): Promise<Array<{ id: string; name: string; phone: string }>>;
  /** Find-or-create the CUSTOMER account for a phone (used when a lead is won). */
  createCustomer(input: { name: string; phone: string }): Promise<UserSummary>;
  createCustomerInvite(customerId: string): Promise<CreatedCustomerInvite>;
  /** Gives a customer who has no number their first one. Refused when somebody else has it. */
  setFirstCustomerPhone(customerId: string, phone: string): Promise<void>;
  listStaffUsers(
    actor: { id: string; role: RoleName; isLead: boolean },
    query: ListUsersQueryDto,
  ): Promise<PaginatedDto<UserDto>>;
  createOnboardingDraft(
    actor: { id: string; role: RoleName; isLead: boolean },
    body: CreateDraftBodyDto,
  ): Promise<UserDto>;
  updateStaffUser(
    actor: { id: string; role: RoleName; isLead: boolean },
    targetId: string,
    body: UpdateUserBodyDto,
  ): Promise<UserDto>;
}
