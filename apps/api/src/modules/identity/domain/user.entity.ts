import type { AttendanceType, EmploymentType, PayBasis, RoleName } from '@vastu/contracts';

export interface User {
  id: string;
  name: string;
  phoneChangedAt?: Date;
  /** Primary login identifier. */
  phone: string;
  /** Extra login phone numbers for CUSTOMER accounts (e.g. spouse, family, architect). */
  additionalPhones: string[];
  role: RoleName;
  permissionOverrides?: import('@vastu/contracts').PermissionOverrides;
  detailsOpen?: boolean;
  rolePending?: boolean;
  customDesignation?: string | null;
  /** Team leader / department head. On an ADMIN it means Super admin. */
  isLead: boolean;
  /** Null for customers. */
  attendanceType: AttendanceType | null;
  /** Rupees per month (salaried; or contractual on a fixed monthly amount). */
  fixedSalary: number;
  employmentType: EmploymentType;
  /** Contractual only: by the day or a fixed monthly amount. */
  payBasis: PayBasis | null;
  /** Rupees per day present (contractual, daily). */
  dailyRate: number;
  /** Own weekly-off rule, or null for their role's / the company's. */
  weeklyOff: string | null;
  /** Null means this person cannot log in (e.g. floor staff tracked by biometric only). */
  passwordHash: string | null;
  active: boolean;
  /** DRAFT while HR is onboarding them: inactive, and left out of rosters and lists. */
  onboarding: 'DRAFT' | null;
  createdAt: Date;
}

export type NewUser = Omit<
  User,
  | 'id'
  | 'createdAt'
  | 'additionalPhones'
  | 'isLead'
  | 'employmentType'
  | 'payBasis'
  | 'dailyRate'
  | 'weeklyOff'
  | 'onboarding'
> & {
  onboarding?: 'DRAFT' | null;
  additionalPhones?: string[];
  isLead?: boolean;
  employmentType?: EmploymentType;
  payBasis?: PayBasis | null;
  dailyRate?: number;
  weeklyOff?: string | null;
};

/** A staff member as HR needs them: how they are tracked and what they are paid. */
export interface StaffMember {
  detailsOpen?: boolean;
  id: string;
  name: string;
  phone: string;
  role: RoleName;
  isLead: boolean;
  designation: string | null;
  /** Null when never set (e.g. the owner's account). */
  attendanceType: AttendanceType | null;
  /** Rupees per month. */
  fixedSalary: number;
  employmentType: EmploymentType;
  payBasis: PayBasis | null;
  dailyRate: number;
  weeklyOff: string | null;
  active: boolean;
}

/** The small shape other modules get through the public contract. */
export interface UserSummary {
  id: string;
  name: string;
  /** 10 digits. */
  phone: string;
  role: RoleName;
  /** Team leader / department head. */
  isLead: boolean;
  designation: string | null;
  /** False for a deactivated account (e.g. someone who must not be added to a project). */
  active: boolean;
}

/** Someone HR is still onboarding, with what the wizard needs to show. */
export interface DraftMember {
  id: string;
  name: string;
  phone: string;
  role: RoleName;
  designation: string | null;
  attendanceType: AttendanceType | null;
  employmentType: EmploymentType;
  payBasis: PayBasis | null;
  dailyRate: number;
  fixedSalary: number;
  canLogin: boolean;
  createdAt: Date;
}

export interface UserListFilter {
  /** Only these accounts. */
  ids?: string[] | undefined;
  /** Only people still being onboarded (otherwise they are left out). */
  drafts?: boolean | undefined;
  page: number;
  pageSize: number;
  search?: string | undefined;
  role?: RoleName | undefined;
  active?: boolean | undefined;
  /** Only team or department leads. */
  lead?: boolean | undefined;
}
