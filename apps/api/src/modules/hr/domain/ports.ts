import type { ExpenseCategory, ExpensePayMode, ExpenseStatus, PayslipEmailStatus } from '@vastu/contracts';
import type {
  AddressPartsDto,
  PreviousJobDto,
  EmployeeCodeConfigDto,
  AttendanceMethod,
  AttendanceType,
  LocationDto,
  RoleName,
  StaffRole,
  EmploymentType,
  PayBasis,
  HrPolicyType,
  HrScopeLevel,
  HrDocumentType,
} from '@vastu/contracts';
import type {
  AttendanceRecord,
  GeneratedRow,
  NewAttendance,
  SalaryRow,
  SalesTarget,
} from './hr.entity.js';
import type { ComponentCalc, ComponentDef, DayOverride, IncomeTaxConfig, LeaveEntry, LeaveTypeRules, LedgerStatus, MinutesByKind, OvertimeMoney, StoredOvertimeRule, PayslipLine, PayslipTotals, StructureResult } from '../engine/index.js';

export interface AttendanceRepositoryPort {
  /** Idempotent: when the day already has an in-time, returns it untouched. */
  checkIn(input: NewAttendance): Promise<{ record: AttendanceRecord; created: boolean }>;
  /** Sets the out-time (the last call wins); null when there is no in-time for the day yet. */
  checkOut(
    userId: string,
    date: string,
    outAt: Date,
    location: LocationDto | null,
  ): Promise<AttendanceRecord | null>;
  find(userId: string, date: string): Promise<AttendanceRecord | null>;
  /** Admin/HR sets a day: creates it, or changes it and marks it corrected. */
  /** Sets an imported day to what the machines say now, without marking it as HR's. */
  mirror(userId: string, date: string, inAt: Date, outAt: Date | null): Promise<void>;
  setDay(input: {
    userId: string;
    date: string;
    inAt: Date;
    outAt: Date | null;
    /** Used only when the day does not exist yet. */
    method: AttendanceMethod;
    byId: string;
    note: string | null;
    at: Date;
  }): Promise<AttendanceRecord>;
  deleteDay(userId: string, date: string): Promise<boolean>;
  forDate(date: string): Promise<AttendanceRecord[]>;
  forUserMonth(userId: string, month: string): Promise<AttendanceRecord[]>;
  forMonth(month: string): Promise<AttendanceRecord[]>;
  /** Every record with `from <= date <= to` (`YYYY-MM-DD`). */
  forRange(from: string, to: string): Promise<AttendanceRecord[]>;
  /** Inserts only the days that do not exist yet; returns how many were created. */
  insertMissing(records: NewAttendance[]): Promise<number>;
}

export interface SalaryRepositoryPort {
  listMonth(month: string): Promise<SalaryRow[]>;
  find(month: string, userId: string): Promise<SalaryRow | null>;
  /**
   * Stores freshly computed rows. A finalized month is never touched; a row someone edited keeps
   * its `payable` (its facts still refresh); every other row is replaced.
   */
  upsertGenerated(rows: GeneratedRow[]): Promise<void>;
  /** Null when the row is missing or its month is finalized. */
  setPayable(
    month: string,
    userId: string,
    payable: number,
    note: string | null,
    byId: string,
    at: Date,
  ): Promise<SalaryRow | null>;
  /** Locks every row of the month, once; returns how many it locked (0 = nothing to lock). */
  finalize(month: string, byId: string, at: Date): Promise<number>;
}

export interface SalesTargetRepositoryPort {
  /** Upserts the target for one person and month. */
  set(month: string, userId: string, amount: number, byId: string, at: Date): Promise<SalesTarget>;
  /** Targets set for exactly this month. */
  forMonth(month: string): Promise<SalesTarget[]>;
  /** Targets set for any month up to and including this one (to carry the latest forward). */
  upToMonth(month: string): Promise<SalesTarget[]>;
}

export interface StaffRecord {
  detailsOpen?: boolean;
  id: string;
  name: string;
  /** Needed only to link a person at the biometric service. */
  phone?: string | null;
  role: RoleName;
  designation: string | null;
  attendanceType: AttendanceType | null;
  fixedSalary: number;
  employmentType: EmploymentType;
  payBasis: PayBasis | null;
  dailyRate: number;
  /** Own weekly-off rule, or null. */
  weeklyOff: string | null;
  active: boolean;
}

/** What HR needs from identity (the adapter wraps identity's public contract). */
export interface StaffDirectoryPort {
  detailsHistory?(userId: string): Promise<{ open: boolean; byId: string; at: Date }[]>;
  designationHistory?(userId: string): Promise<{ before: string; after: string; byId: string; at: Date }[]>;
  all(): Promise<StaffRecord[]>;
  /** One person by id, including someone still being onboarded (who is not in `all`). */
  one(userId: string): Promise<StaffRecord | null>;
}

/** A file kept on a person's HR record. */
export interface EmployeeDocument {
  id: string;
  userId: string;
  /** Null for files from before the document master. */
  typeId: string | null;
  /** The kind's name, copied when the file was added (a rename later does not rewrite old records). */
  typeName: string;
  /** The typed name of an "Other" document. */
  customName: string | null;
  number: string | null;
  /** The old fixed kind, kept on files from before the master. */
  type: HrDocumentType | null;
  label: string;
  publicId: string;
  format: string;
  bytes: number;
  resourceType: 'image' | 'raw' | null;
  uploadedById: string | null;
  uploadedAt: Date;
}

/** A kind of document in the master list. */
export interface DocType {
  id: string;
  name: string;
  hasNumber: boolean;
  numberLabel: string | null;
  numberPattern: string | null;
  minImages: number;
  maxImages: number;
  required: boolean;
  active: boolean;
  custom: boolean;
  order: number;
}

export interface DocTypeRepositoryPort {
  /** Every kind in order; seeds the standard ones the first time. */
  list(): Promise<DocType[]>;
  find(id: string): Promise<DocType | null>;
  create(d: Omit<DocType, 'id'>): Promise<DocType>;
  update(id: string, patch: Partial<Omit<DocType, 'id' | 'custom'>>): Promise<DocType | null>;
}

export interface EmployeeDocumentRepositoryPort {
  forUser(userId: string): Promise<EmployeeDocument[]>;
  count(userId: string): Promise<number>;
  find(userId: string, id: string): Promise<EmployeeDocument | null>;
  /** Adds it, or returns the one already registered for the same stored file. */
  add(d: Omit<EmployeeDocument, 'id'>): Promise<EmployeeDocument>;
  remove(userId: string, id: string): Promise<boolean>;
  /** Sets the number on these files (every image of one document). */
  setNumber(userId: string, ids: string[], number: string | null): Promise<void>;
  /** Removes every document of a person; returns their stored files' ids. */
  removeAll(userId: string): Promise<string[]>;
}

/** Someone HR is still onboarding. */
export interface DraftRecord {
  id: string;
  name: string;
  phone: string;
  role: string;
  designation: string | null;
  employmentType: EmploymentType;
  payBasis: PayBasis | null;
  dailyRate: number;
  fixedSalary: number;
  canLogin: boolean;
  createdAt: Date;
}

export interface OnboardingDirectoryPort {
  drafts(): Promise<DraftRecord[]>;
  /** False when they are not a draft. */
  finish(userId: string): Promise<boolean>;
  discard(userId: string): Promise<boolean>;
  /** False when they are not a draft. Throws a conflict when the number is taken. */
  setPhone(userId: string, phone: string): Promise<boolean>;
}

export interface HrSettingsPort {
  /** The company weekly-off rule text, e.g. `SUN; SAT:1,3` (Admin-editable in Settings). */
  weeklyOff(): Promise<string>;
  /** The company weekly-off rule saved in HR masters. */
  weeklyOffVersions(): Promise<Array<{ scope: { level: HrScopeLevel; ref: string | null }; effectiveFrom: string; payload: { rule: string } }>>;
  /** Every holiday (all years; a handful a year). */
  holidays(): Promise<Holiday[]>;
  /** Work state per person, from HR profiles (for state holidays). */
  workStates(): Promise<Map<string, string>>;
}

export interface Holiday {
  id: string;
  date: string;
  name: string;
  /** Empty = everyone. */
  states: string[];
}

// ---- HR Settings, employee profiles, audit (ADR-0013) ----

export interface StoredPolicyVersion {
  type: HrPolicyType;
  scope: { level: HrScopeLevel; ref: string | null };
  effectiveFrom: string;
  payload: unknown;
  note: string | null;
  changedById: string | null;
  changedAt: Date;
}

export interface HrPolicyRepositoryPort {
  /** Every version of a type (any scope), any order. */
  list(type: HrPolicyType): Promise<StoredPolicyVersion[]>;
  listAll(): Promise<StoredPolicyVersion[]>;
  /** Insert, or replace the version with the same type, scope and start date. */
  upsert(v: StoredPolicyVersion): Promise<void>;
  /** True when it existed. */
  remove(type: HrPolicyType, scope: StoredPolicyVersion['scope'], effectiveFrom: string): Promise<boolean>;
}

export interface EmployeeProfile {
  userId: string;
  employeeCode: string | null;
  joiningDate: string | null;
  probationEndsOn: string | null;
  confirmedOn: string | null;
  contractEndsOn: string | null;
  workState: string | null;
  gender: 'FEMALE' | 'MALE' | 'OTHER' | null;
  dateOfBirth: string | null;
  pan: string | null;
  uan: string | null;
  esiNumber: string | null;
  bankAccountName: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  alternateMobile: string | null;
  emergencyName: string | null;
  emergencyMobile: string | null;
  email: string | null;
  presentAddress: string | null;
  presentAddressParts: AddressPartsDto | null;
  addressSame: boolean;
  permanentAddressParts: AddressPartsDto | null;
  permanentAddress: string | null;
  qualification: string | null;
  course: string | null;
  passingYear: number | null;
  skills: string | null;
  previousJobs: PreviousJobDto[];
  previousEmployer: string | null;
  previousRole: string | null;
  experienceYears: number | null;
  reportingManagerId: string | null;
  departmentId: string | null;
  pfMember: 'YES' | 'NO' | null;
  /** How their overtime is paid: the company rate, their own rate, or not at all. */
  overtime: { type: 'COMPANY' | 'CUSTOM' | 'NONE'; ratePerHour?: number | undefined };
  status: 'ACTIVE' | 'NOTICE' | 'EXITED';
  resignedOn: string | null;
  lastWorkingDay: string | null;
  exitReason: string | null;
  loginDisabledAt?: Date | null;
  sessionsInvalidBefore?: Date | null;
  paidWeeklyOffs?: boolean;
  paidHolidays?: boolean;
  noticeWaived: boolean;
  updatedById: string | null;
  updatedAt: Date | null;
}

export interface EmployeeCodeConfigRepositoryPort {
  /** Null until HR has changed it from the default. */
  get(): Promise<EmployeeCodeConfigDto | null>;
  save(config: EmployeeCodeConfigDto): Promise<void>;
}

export interface EmployeeProfileRepositoryPort {
  find(userId: string): Promise<EmployeeProfile | null>;
  all(): Promise<EmployeeProfile[]>;
  save(profile: EmployeeProfile): Promise<void>;
  /** Null when no other profile uses the code. */
  findByCode(employeeCode: string): Promise<EmployeeProfile | null>;
  remove(userId: string): Promise<void>;
}

export interface HrAuditEntry {
  id: string;
  at: Date;
  actorId: string | null;
  /** What kind of thing changed: `policy:statutory.in`, `employeeProfile`. */
  entity: string;
  entityId: string;
  action: string;
  before: unknown;
  after: unknown;
  note: string | null;
}

/** Append-only: who changed what, from what, to what. */
export interface HrAuditPort {
  record(entry: Omit<HrAuditEntry, 'id'>): Promise<void>;
  list(filter: { entity?: string | undefined; entityId?: string | undefined; limit: number }): Promise<HrAuditEntry[]>;
}

/** Display names for people ids (who changed a setting). Unknown ids are absent. */
export interface PeopleNamesPort {
  names(ids: string[]): Promise<Map<string, string>>;
}

// ---- salary structure (Phase 1) ----

export interface SalaryTemplate {
  id: string;
  name: string;
  description: string | null;
  components: ComponentDef[];
  active: boolean;
  /** Made for this one person (their id); not one of the company's templates. */
  personalFor?: string | null;
  updatedById: string | null;
  updatedAt: Date;
}

export interface SalaryTemplateRepositoryPort {
  list(): Promise<SalaryTemplate[]>;
  find(id: string): Promise<SalaryTemplate | null>;
  create(t: Omit<SalaryTemplate, 'id'>): Promise<SalaryTemplate>;
  update(id: string, t: Omit<SalaryTemplate, 'id'>): Promise<SalaryTemplate | null>;
  /** Null when another template already has the name. */
  findByName(name: string): Promise<SalaryTemplate | null>;
}

export interface SalaryRevision {
  id: string;
  userId: string;
  effectiveFrom: string;
  templateId: string;
  templateName: string;
  ctcAnnual: number;
  overrides: Record<string, ComponentCalc>;
  /** What was computed, frozen: later rule changes never alter it. */
  breakdown: StructureResult & { overridden: string[] };
  /** The components it was computed from (personal rules applied), frozen too. Absent on early revisions. */
  components?: ComponentDef[] | undefined;
  note: string | null;
  createdById: string | null;
  createdAt: Date;
}

export interface SalaryRevisionRepositoryPort {
  forUser(userId: string): Promise<SalaryRevision[]>;
  /** Every revision of everyone (for "who is on this template" and the salary sheet). */
  all(): Promise<SalaryRevision[]>;
  /** Insert, or replace the person's revision starting on the same date. */
  upsert(r: Omit<SalaryRevision, 'id'>): Promise<SalaryRevision>;
  remove(userId: string, id: string): Promise<boolean>;
}

/** Monthly gross (rupees) of each person's salary in force on a date; absent = no salary set. */
export interface MonthlyGrossPort {
  grossOn(date: string): Promise<Map<string, number>>;
}

// ---- holidays, corrections (Phase 2) ----

export interface HolidayRepositoryPort {
  all(): Promise<Holiday[]>;
  create(h: Omit<Holiday, 'id'>): Promise<Holiday>;
  update(id: string, h: Omit<Holiday, 'id'>): Promise<Holiday | null>;
  remove(id: string): Promise<Holiday | null>;
}

export type RegularizationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface Regularization {
  id: string;
  userId: string;
  date: string;
  inAt: Date;
  outAt: Date | null;
  reason: string;
  status: RegularizationStatus;
  before: { inAt: Date | null; outAt: Date | null };
  decidedById: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  createdAt: Date;
}

export interface RegularizationRepositoryPort {
  create(r: Omit<Regularization, 'id'>): Promise<Regularization>;
  find(id: string): Promise<Regularization | null>;
  list(filter: { userIds?: string[] | undefined; status?: RegularizationStatus | undefined }): Promise<Regularization[]>;
  /** Only moves a PENDING one; null when it was no longer pending. */
  decide(id: string, status: Exclude<RegularizationStatus, 'PENDING'>, byId: string, at: Date, note: string | null): Promise<Regularization | null>;
}

// ---- leave (Phase 3) ----

export interface LeaveType extends LeaveTypeRules {
  id: string;
  name: string;
  halfDayAllowed: boolean;
  encashOnExit: boolean;
  usableOnProbation: boolean;
  employmentTypes: string[];
  active: boolean;
}

export interface LeaveTypeRepositoryPort {
  all(): Promise<LeaveType[]>;
  create(t: Omit<LeaveType, 'id'>): Promise<LeaveType>;
  update(id: string, t: Omit<LeaveType, 'id'>): Promise<LeaveType | null>;
}

export interface StoredLeaveEntry extends LeaveEntry {
  userId: string;
  byId: string | null;
  at: Date;
}

export interface LeaveLedgerRepositoryPort {
  forUser(userId: string): Promise<StoredLeaveEntry[]>;
  forUsers(userIds: string[]): Promise<StoredLeaveEntry[]>;
  /** Inserts; an entry whose key already exists for that person and type is skipped. */
  add(entries: StoredLeaveEntry[]): Promise<void>;
}

export type LeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface LeaveRequest {
  id: string;
  userId: string;
  typeCode: string;
  from: string;
  to: string;
  halfDay: boolean;
  /** The dates the leave covers (weekly offs and holidays left out unless the type counts them). */
  dates: string[];
  days: number;
  reason: string;
  /** Taken as loss of pay whatever the type says (HR's choice when adding leave for someone). */
  unpaid?: boolean | undefined;
  /** HR added it for the person; it was approved on the spot. */
  byHr?: boolean | undefined;
  status: LeaveRequestStatus;
  decidedById: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  createdAt: Date;
}

export interface LeaveRequestRepositoryPort {
  create(r: Omit<LeaveRequest, 'id'>): Promise<LeaveRequest>;
  find(id: string): Promise<LeaveRequest | null>;
  list(filter: { userIds?: string[] | undefined; statuses?: LeaveRequestStatus[] | undefined; overlaps?: { from: string; to: string } | undefined }): Promise<LeaveRequest[]>;
  /** Moves it only from one of `from`; null when it was not in one of them. */
  setStatus(id: string, from: LeaveRequestStatus[], to: LeaveRequestStatus, byId: string, at: Date, note: string | null): Promise<LeaveRequest | null>;
}

/** Leave taken on each date, per person, for the day ledger. */
export interface LeaveDaysPort {
  forMonth(month: string): Promise<Map<string, Map<string, { type: string; fraction: 1 | 0.5; paid: boolean }>>>;
}

// ---- payroll runs (Phase 4) ----

export type PayrollStatus = 'DRAFT' | 'FINALIZED' | 'PAID';

export interface PayrollRun {
  id: string;
  kind: 'REGULAR' | 'SETTLEMENT';
  /** SETTLEMENT: the person leaving. */
  subjectUserId: string | null;
  month: string;
  status: PayrollStatus;
  revision: number;
  totals: { people: number; gross: number; deductions: number; employer: number; net: number; warnings: number };
  skipped: Array<{ userId: string; name: string; reason: string }>;
  notes: string[];
  createdById: string | null;
  createdAt: Date;
  finalizedById: string | null;
  finalizedAt: Date | null;
  paidOn: string | null;
  paymentRef: string | null;
  history: Array<{ at: Date; byId: string | null; action: string; note: string | null }>;
}

export type AdjustmentSource =
  | { type: 'ARREARS'; month: string; revisionId: string }
  | { type: 'ENCASH'; key: string }
  | { type: 'EXIT_ENCASH'; typeCode: string; days: number }
  | { type: 'GRATUITY' }
  | { type: 'NOTICE' }
  | { type: 'LOAN'; loanId: string; /** Paise still owed before this month's recovery. */ balance: number }
  | { type: 'TDS' }
  | { type: 'OVERTIME' }
  /** An expense claim paid back with salary: not taxed, not wages. */
  | { type: 'EXPENSE'; claimId: string }
  | null;

export interface PayslipAdjustment {
  id: string;
  label: string;
  kind: 'EARNING' | 'DEDUCTION';
  /** Paise. */
  amount: number;
  note: string | null;
  auto: boolean;
  source: AdjustmentSource;
  byId: string | null;
  /** HR set this amount by hand (kept when the run is recalculated). */
  overridden?: boolean;
}

export interface Payslip {
  isWorker?: boolean;
  id: string;
  runId: string;
  month: string;
  userId: string;
  name: string;
  designation: string | null;
  employeeCode: string | null;
  employmentType: string;
  basis: 'STRUCTURE' | 'FIXED' | 'DAILY' | 'MONTHLY_FLAT';
  revisionId: string | null;
  templateName: string | null;
  ctcAnnual: number | null;
  days: {
    days: number;
    workingDays: number;
    present: number;
    halfDays: number;
    absent: number;
    leave: number;
    holidays: number;
    weeklyOffs: number;
    lopDays: number;
    paidDays: number;
  };
  factor: number;
  factorExplain: string;
  lines: PayslipLine[];
  adjustments: PayslipAdjustment[];
  totals: PayslipTotals;
  /** For statutory returns (rupees). */
  statutory: { epfWages: number; epsWages: number; epfEmployee: number; epfEmployer: number; eps: number; esiGross: number; esiEmployee: number; esiEmployer: number; pt: number };
  warnings: Array<{ code: string; message: string }>;
  bank: { accountName: string | null; accountNumber: string | null; ifsc: string | null };
  ids: { uan: string | null; esiNumber: string | null; pan: string | null };
  workState: string | null;
  /** Overtime: what the punches show, the rule in force, and any figures HR set. */
  overtime?: PayslipOvertime | null | undefined;
  /** HR's hand edits of the days of the draft month; kept when the run is recalculated. */
  dayOverrides?: PayslipDayOverride[] | undefined;
  /**
   * Where this person's payslip stands. Missing on payslips made before payslips were finalized
   * one by one: they follow their run.
   */
  status?: PayrollStatus | undefined;
  finalizedAt?: Date | null | undefined;
  finalizedById?: string | null | undefined;
  paidOn?: string | null | undefined;
  paymentRef?: string | null | undefined;
  /** HR's choice for the draft: overtime of this month held back for later, and earlier dues paid now. Kept on recalculation. */
  overtimePlan?: { carryMinutes: number; payDueMinutes: number } | undefined;
  /** The month day by day as counted (with the edits applied). */
  dayRows?: PayslipDayRow[] | undefined;
  /** For TDS: the financial year so far and the tax rules (salaried staff only). */
  taxBasis?: { paidSoFar: number; tdsSoFar: number; monthlyGross: number; final: boolean; cfg: IncomeTaxConfig & { enabled: boolean } } | null | undefined;
}

export interface PayslipOvertime {
  /** The company's overtime rule pays overtime. */
  allowed: boolean;
  /** The rule as it was when the payslip was worked out (old payslips: a multiplier or three). */
  rule: StoredOvertimeRule;
  /** Old payslips only. */
  designation?: string | null | undefined;
  /** Paise paid for each overtime hour. Missing on old payslips, which have `hourlyRate`. */
  ratePerHour?: number | undefined;
  /** Old payslips only: paise an hour before the multipliers. */
  hourlyRate?: number | undefined;
  /** Not paid for this person: their profile says no overtime. */
  personOff?: boolean | undefined;
  /** From the punches (and HR's edits of the days' times), whether or not it is paid. */
  system: MinutesByKind;
  /** Minutes paid, by kind of day: the days' overtime when the rule pays, plus days HR set by hand. Missing on old payslips. */
  paid?: MinutesByKind | undefined;
  /** This month's overtime held back, to be paid in a later month. */
  carry?: OvertimeMoney | undefined;
  /** Dues of earlier months paid with this payslip. */
  duePaid?: OvertimeMoney | undefined;
  /** What earlier months had carried and not paid out yet, when this payslip was worked out (before paying any). */
  dueBefore?: OvertimeMoney | undefined;
  /** Old payslips only (limits that no longer exist). */
  overDay?: string[] | undefined;
  overWeek?: string[] | undefined;
  /** Old payslips only: HR's own figures, which replaced both the punches and the rule. */
  hr?: { minutes: MinutesByKind; note: string | null; byId: string | null; byName: string | null; at: Date } | null | undefined;
}

/** HR's hand edit of one day of a draft payslip. */
export type PayslipDayOverride = DayOverride;

/** One day as the draft payslip counted it. */
export interface PayslipDayRow {
  date: string;
  status: LedgerStatus;
  inTime: string | null;
  outTime: string | null;
  workedMinutes: number | null;
  overtimeMinutes: number;
  overtimeSet: boolean;
  paid: number;
  lop: number;
  working: boolean;
  reason: string;
  edited: boolean;
  note: string | null;
  original: { status: LedgerStatus; inTime: string | null; outTime: string | null; overtimeMinutes: number } | null;
}

export interface PayrollRepositoryPort {
  listRuns(): Promise<PayrollRun[]>;
  findRun(id: string): Promise<PayrollRun | null>;
  /** The REGULAR run of a month. */
  findRunByMonth(month: string): Promise<PayrollRun | null>;
  /** A person's settlement run, if one was started. */
  findSettlement(userId: string): Promise<PayrollRun | null>;
  createRun(r: Omit<PayrollRun, 'id'>): Promise<PayrollRun>;
  /** Only when the run is in one of `from`; null otherwise. */
  updateRun(id: string, from: PayrollStatus[], patch: Partial<Omit<PayrollRun, 'id' | 'month'>>): Promise<PayrollRun | null>;
  payslips(runId: string): Promise<Payslip[]>;
  /** Replaces every payslip of a run. */
  replacePayslips(runId: string, payslips: Array<Omit<Payslip, 'id' | 'runId'>>): Promise<void>;
  /** Replaces the payslips of everyone but `keepUserIds` (finalized people keep theirs, ids and all). */
  replaceDrafts(runId: string, keepUserIds: string[], payslips: Array<Omit<Payslip, 'id' | 'runId'>>): Promise<void>;
  savePayslip(p: Payslip): Promise<void>;
  payslipsForUser(userId: string): Promise<Payslip[]>;
  findPayslip(id: string): Promise<Payslip | null>;
}

/** Whether a month's payroll is finalized, so its days and leave must not change. */
export interface PayrollLockPort {
  /**
   * With a person: their own payslip of that month is finalized. Without: the month is locked for
   * everything that is not about one person (holidays, rules), which is once anyone is finalized.
   */
  isLocked(month: string, userId?: string): Promise<boolean>;
}

// ---- lifecycle (Phase 5) ----

export interface LifecycleEvent {
  userId: string;
  type: 'PROBATION_CONFIRMED' | 'PROBATION_EXTENDED' | 'DEPARTMENT_TRANSFERRED' | 'DESIGNATION_CHANGED' | 'DETAILS_REOPENED' | 'DETAILS_CLOSED' | 'EXIT_STARTED' | 'EXIT_CANCELLED' | 'SETTLEMENT_STARTED' | 'EXITED';
  date: string;
  note: string | null;
  byId: string | null;
  at: Date;
}

export interface LifecycleEventRepositoryPort {
  add(e: LifecycleEvent): Promise<void>;
  forUser(userId: string): Promise<LifecycleEvent[]>;
}

/** Switches a staff login on or off (identity owns it). */
export interface StaffAccessPort {
  setActive(userId: string, active: boolean): Promise<void>;
}

/** What payroll needs from leave and lifecycle to settle someone leaving. */
export interface SettlementHooks {
  /** Balances that are paid out on exit (types marked so), in days. */
  exitBalances(userId: string): Promise<Array<{ typeCode: string; name: string; days: number }>>;
  reversePayout(userId: string, runId: string, revision: number, actorId: string): Promise<void>;
  /** Pay leave once for this revision and catch up any due exit. */
  completed(input: { userId: string; runId: string; revision: number; lastWorkingDay: string; actorId: string; encashed: Array<{ typeCode: string; days: number }> }): Promise<void>;
}

// ---- loans and advances (Phase 6) ----

export interface Loan {
  id: string;
  userId: string;
  kind: 'ADVANCE' | 'LOAN';
  amount: number;
  issuedOn: string;
  /** Rupees a month; null = take as much as the pay allows. */
  monthlyRecovery: number | null;
  startMonth: string;
  skipMonths: string[];
  note: string | null;
  status: 'ACTIVE' | 'CLOSED';
  closedNote: string | null;
  createdById: string | null;
  createdAt: Date;
}

export interface LoanRepositoryPort {
  list(filter: { userId?: string | undefined; status?: Loan['status'] | undefined }): Promise<Loan[]>;
  find(id: string): Promise<Loan | null>;
  create(l: Omit<Loan, 'id'>): Promise<Loan>;
  update(id: string, patch: Partial<Omit<Loan, 'id' | 'userId'>>): Promise<Loan | null>;
}


// ---- work locations and biometric machines ----

export interface WorkLocation {
  id: string;
  name: string;
  state: string | null;
  address: string | null;
  active: boolean;
}

export interface WorkLocationRepositoryPort {
  list(): Promise<WorkLocation[]>;
  find(id: string): Promise<WorkLocation | null>;
  create(l: Omit<WorkLocation, 'id'>): Promise<WorkLocation>;
  update(id: string, patch: Partial<Omit<WorkLocation, 'id'>>): Promise<WorkLocation | null>;
  remove(id: string): Promise<boolean>;
}

/** A machine as the provider reports it. */
export interface ProviderDevice {
  serial: string;
  name: string | null;
  model: string | null;
  lastActive: Date | null;
}

export interface ProviderPunch {
  providerStaffId: string;
  at: Date;
  kind: 'IN' | 'OUT' | 'OTHER';
  /** The machine it was made on; null for the service's phone app (or when it does not say). */
  deviceSerial?: string | null;
  /** The time exactly as the service wrote it; it names the punch when moving it. */
  time?: string;
}

export interface ProviderPerson {
  providerStaffId: string;
  name: string;
  phoneLast4: string | null;
}

export type EnrolOutcome = 'added' | 'failed' | 'manual_add_needed' | 'not_attempted';

/**
 * Reads biometric machines through a service (SalaryBox first; others can be added behind the same
 * port). Nothing here knows which one is in use.
 */
export interface BiometricProviderPort {
  readonly name: 'SALARYBOX' | 'NONE';
  configured(): boolean;
  listDevices(): Promise<ProviderDevice[]>;
  /** Everyone the service knows, on a machine or not. */
  listStaff(): Promise<ProviderPerson[]>;
  /** People currently on a machine, with the ID each has there. */
  listDeviceStaff(serial: string): Promise<Array<{ providerStaffId: string; name: string; biometricId: string }>>;
  /** Finds the person at the service by phone, or adds them; returns their service ID. */
  ensureStaff(person: { name: string; phone: string; employeeCode: string | null }): Promise<string>;
  /** Every punch from `from` to `to` (business dates, inclusive). */
  listPunches(from: string, to: string): Promise<ProviderPunch[]>;
  /** Adds a missed punch. Punches cannot be removed at the service afterwards. */
  addPunch(p: { providerStaffId: string; date: string; type: 'IN' | 'OUT'; at: Date }): Promise<void>;
  /** Moves a punch, named by its day, type and current time. */
  movePunch(p: { providerStaffId: string; date: string; type: 'IN' | 'OUT'; time: string; at: Date }): Promise<void>;
  /** Puts people on a machine; each comes back with what happened. */
  enrol(
    serial: string,
    providerStaffIds: string[],
  ): Promise<Array<{ providerStaffId: string; biometricId: string; result: EnrolOutcome }>>;
}

export interface BiometricDevice {
  id: string;
  provider: string;
  serial: string;
  name: string | null;
  model: string | null;
  locationId: string | null;
  lastActive: Date | null;
  enrolledCount: number | null;
  syncedAt: Date | null;
}

export interface BiometricDeviceRepositoryPort {
  list(): Promise<BiometricDevice[]>;
  find(id: string): Promise<BiometricDevice | null>;
  findBySerial(provider: string, serial: string): Promise<BiometricDevice | null>;
  create(d: Omit<BiometricDevice, 'id'>): Promise<BiometricDevice>;
  update(id: string, patch: Partial<Omit<BiometricDevice, 'id' | 'provider' | 'serial'>>): Promise<BiometricDevice | null>;
}

export interface EmployeeBiometric {
  userId: string;
  locationId: string | null;
  providerStaffId: string | null;
  biometricId: string | null;
  deviceId: string | null;
  enrolledAt: Date | null;
}

export interface EmployeeBiometricRepositoryPort {
  find(userId: string): Promise<EmployeeBiometric | null>;
  all(): Promise<EmployeeBiometric[]>;
  save(b: EmployeeBiometric): Promise<void>;
}

export interface PunchSyncLog {
  at: Date;
  from: string;
  to: string;
  imported: number;
  skippedCorrected: number;
  skippedLocked: number;
  unmapped: Array<{ providerStaffId: string; name: string | null; punches: number }>;
}

export interface PunchSyncLogRepositoryPort {
  latest(): Promise<PunchSyncLog | null>;
  save(l: PunchSyncLog): Promise<void>;
}

/** Whether HR's change to one day reached the biometric service. */
export interface PunchPush {
  userId: string;
  date: string;
  status: 'SENT' | 'FAILED' | 'NOT_SENT';
  reason: string | null;
  at: Date;
}

export interface PunchPushRepositoryPort {
  /** One row per person and day. */
  save(p: PunchPush): Promise<void>;
  recent(limit: number): Promise<PunchPush[]>;
}

/** Days HR removed, so the punch import does not bring them back. */
export interface RemovedDayRepositoryPort {
  add(userId: string, date: string): Promise<void>;
  clear(userId: string, date: string): Promise<void>;
  has(userId: string, date: string): Promise<boolean>;
}

/** HR's hand edit of one person's day, kept on the attendance records (payroll and the reports read it). */
export interface DayAdjustment {
  userId: string;
  date: string;
  status?: DayOverride['status'] | undefined;
  inTime?: string | null | undefined;
  outTime?: string | null | undefined;
  overtimeMinutes?: number | undefined;
  unpaid?: boolean | undefined;
  note: string | null;
  byId: string | null;
  at: Date;
}

export interface DayAdjustmentRepositoryPort {
  forMonth(month: string): Promise<DayAdjustment[]>;
  forUserMonth(userId: string, month: string): Promise<DayAdjustment[]>;
  forRange(from: string, to: string): Promise<DayAdjustment[]>;
  find(userId: string, date: string): Promise<DayAdjustment | null>;
  /** One per person and day; saving again replaces it. */
  save(a: DayAdjustment): Promise<void>;
  remove(userId: string, date: string): Promise<boolean>;
}

/**
 * HR's choice for one person's overtime of one month: how much of it to hold back (due) and how
 * much of the dues of earlier months to pay. Payroll reads it whenever it works the payslip out.
 */
export interface OvertimeDecision {
  userId: string;
  month: string;
  carryMinutes: number;
  payDueMinutes: number;
  byId: string | null;
  at: Date;
}

export interface OvertimeDecisionRepositoryPort {
  forMonth(month: string): Promise<OvertimeDecision[]>;
  find(userId: string, month: string): Promise<OvertimeDecision | null>;
  save(d: OvertimeDecision): Promise<void>;
}

// ---- departments ----

export interface Department {
  id: string;
  name: string;
  active: boolean;
  /** Roles that start in this department. */
  roles: StaffRole[];
}

export interface DepartmentRepositoryPort {
  list(): Promise<Department[]>;
  find(id: string): Promise<Department | null>;
  create(d: Omit<Department, 'id'>): Promise<Department>;
  update(id: string, patch: Partial<Omit<Department, 'id'>>): Promise<Department | null>;
  remove(id: string): Promise<boolean>;
}

// ---- letters ----

export interface LetterTemplate {
  id: string;
  name: string;
  body: string;
  approver: string | null;
  active: boolean;
}
export interface LetterTemplateRepositoryPort {
  list(): Promise<LetterTemplate[]>;
  find(id: string): Promise<LetterTemplate | null>;
  create(t: Omit<LetterTemplate, 'id'>): Promise<LetterTemplate>;
  update(id: string, patch: Partial<Omit<LetterTemplate, 'id'>>): Promise<LetterTemplate | null>;
}

export interface GeneratedLetter {
  id: string;
  userId: string;
  employeeName: string;
  employeeCode: string | null;
  templateId: string;
  templateName: string;
  effectiveDate: string;
  text: string;
  status: 'DRAFT' | 'ISSUED';
  createdAt: Date;
  createdByName: string | null;
  issuedAt: Date | null;
}
export interface GeneratedLetterRepositoryPort {
  list(filter?: { userId?: string }): Promise<GeneratedLetter[]>;
  find(id: string): Promise<GeneratedLetter | null>;
  create(l: Omit<GeneratedLetter, 'id'>): Promise<GeneratedLetter>;
  update(id: string, patch: Partial<Omit<GeneratedLetter, 'id'>>): Promise<GeneratedLetter | null>;
  remove(id: string): Promise<void>;
}

/** One payslip email: one row per person per run, the queue the sender works through. */
export interface PayslipMail {
  id: string;
  runId: string;
  userId: string;
  payslipId: string;
  status: Exclude<PayslipEmailStatus, 'NOT_SENT'>;
  to: string | null;
  attempts: number;
  error: string | null;
  nextAttemptAt: Date;
  /** Kept when queued again, so the next mail says it is a revised payslip. */
  sentAt: Date | null;
}

export interface PayslipMailRepositoryPort {
  forRun(runId: string): Promise<PayslipMail[]>;
  /** Queues (again) the mail of each payslip. One already being sent is left alone. */
  queue(items: Array<{ runId: string; userId: string; payslipId: string }>, at: Date): Promise<void>;
  /** Takes the oldest mail that is due, marking it SENDING so no one else takes it. */
  claim(at: Date): Promise<PayslipMail | null>;
  save(mail: PayslipMail): Promise<void>;
  /** Drops what has not gone yet for these people (their payslip was reopened). */
  cancel(runId: string, userIds: string[]): Promise<void>;
  /** Mail left SENDING since before `before` (the server stopped mid-send) is queued again. */
  requeueStale(before: Date): Promise<void>;
}

/** What payroll tells the mail side. Neither call may fail or slow down payroll. */
export interface PayslipMailHooks {
  finalized(slips: Array<{ runId: string; userId: string; payslipId: string }>): Promise<void>;
  reopened(runId: string, userIds: string[]): Promise<void>;
}

export interface ExpenseProof {
  publicId: string;
  name: string;
  format: string;
  bytes: number;
}

export interface ExpenseClaim {
  id: string;
  userId: string;
  date: string;
  category: ExpenseCategory;
  /** Paise. */
  amount: number;
  note: string;
  proofs: ExpenseProof[];
  status: ExpenseStatus;
  payMode: ExpensePayMode;
  /** The finalized payslip that carries it. */
  payslip: { runId: string; month: string } | null;
  paid: { via: 'DIRECT' | 'PAYSLIP'; on: string; reference: string | null; byId: string } | null;
  createdById: string;
  createdAt: Date;
  decidedById: string | null;
  decisionNote: string | null;
}

/** What payroll needs of the claims. */
export interface PayrollExpensesPort {
  /** Approved, to be paid with salary, on no finalized payslip and not paid. */
  waitingForSalary(userId: string): Promise<ExpenseClaim[]>;
  putOnPayslip(ids: string[], payslip: { runId: string; month: string }): Promise<void>;
  /** Their payslip of the run was reopened: the claims on it wait again. */
  takeOffPayslip(runId: string, userIds: string[]): Promise<void>;
  paidWithPayslip(runId: string, userIds: string[], paid: { on: string; reference: string | null; byId: string }): Promise<void>;
}

export interface ExpenseRepositoryPort extends PayrollExpensesPort {
  find(id: string): Promise<ExpenseClaim | null>;
  /** Newest first. */
  list(filter: { userIds?: string[]; statuses?: ExpenseStatus[] }): Promise<ExpenseClaim[]>;
  create(claim: Omit<ExpenseClaim, 'id'>): Promise<ExpenseClaim>;
  /**
   * Changes a claim only while it is still in one of `from`, unpaid and on no finalized payslip.
   * False: someone else got there first.
   */
  change(id: string, from: ExpenseStatus[], patch: Partial<Pick<ExpenseClaim, 'status' | 'payMode' | 'paid' | 'decidedById' | 'decisionNote'>>): Promise<boolean>;
}
