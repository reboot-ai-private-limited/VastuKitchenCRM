import mongoose, { Schema, type Model, type Types } from 'mongoose';
import {
  EMPLOYEE_STATUSES,
  GENDERS,
  HR_DOCUMENT_TYPES,
  HR_POLICY_TYPES,
  HR_SCOPE_LEVELS,
  type AddressPartsDto,
  type PreviousJobDto,
} from '@vastu/contracts';

/**
 * HR Settings, employee profiles and the HR audit trail (ADR-0013). Every collection carries a
 * `tenantId` so a multi-tenant product can adopt the module as is; this app has one tenant.
 */
export const DEFAULT_TENANT = 'default';

export interface HrPolicyDoc {
  tenantId: string;
  type: (typeof HR_POLICY_TYPES)[number];
  scopeLevel: (typeof HR_SCOPE_LEVELS)[number];
  /** '' for ORG, so the unique index treats "no ref" as one value. */
  scopeRef: string;
  effectiveFrom: string;
  payload: unknown;
  note: string | null;
  changedById: Types.ObjectId | null;
  changedAt: Date;
}

const hrPolicySchema = new Schema<HrPolicyDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    type: { type: String, enum: HR_POLICY_TYPES, required: true },
    scopeLevel: { type: String, enum: HR_SCOPE_LEVELS, required: true },
    scopeRef: { type: String, default: '' },
    effectiveFrom: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    note: { type: String, default: null },
    changedById: { type: Schema.Types.ObjectId, default: null },
    changedAt: { type: Date, required: true },
  },
  { collection: 'hr_policies', minimize: false },
);
hrPolicySchema.index({ tenantId: 1, type: 1, scopeLevel: 1, scopeRef: 1, effectiveFrom: 1 }, { unique: true });

export const HrPolicyModel: Model<HrPolicyDoc> =
  (mongoose.models['HrPolicy'] as Model<HrPolicyDoc>) ?? mongoose.model<HrPolicyDoc>('HrPolicy', hrPolicySchema);

export interface EmployeeProfileDoc {
  tenantId: string;
  userId: Types.ObjectId;
  employeeCode: string | null;
  joiningDate: string | null;
  probationEndsOn: string | null;
  confirmedOn: string | null;
  contractEndsOn: string | null;
  workState: string | null;
  gender: (typeof GENDERS)[number] | null;
  dateOfBirth: string | null;
  pan: string | null;
  uan: string | null;
  esiNumber: string | null;
  bankAccountName: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  alternateMobile?: string | null;
  emergencyName?: string | null;
  emergencyMobile?: string | null;
  email?: string | null;
  presentAddress?: string | null;
  presentAddressParts?: AddressPartsDto | null;
  addressSame?: boolean;
  permanentAddressParts?: AddressPartsDto | null;
  permanentAddress?: string | null;
  qualification?: string | null;
  course?: string | null;
  passingYear?: number | null;
  skills?: string | null;
  previousJobs?: PreviousJobDto[];
  previousEmployer?: string | null;
  previousRole?: string | null;
  experienceYears?: number | null;
  reportingManagerId?: string | null;
  departmentId?: string | null;
  pfMember?: 'YES' | 'NO' | null;
  overtime?: { type: 'COMPANY' | 'CUSTOM' | 'NONE'; ratePerHour?: number | null; graceMinutes?: number | null; stepMinutes?: number | null } | null;
  status: (typeof EMPLOYEE_STATUSES)[number];
  resignedOn: string | null;
  lastWorkingDay: string | null;
  exitReason: string | null;
  loginDisabledAt?: Date | null;
  sessionsInvalidBefore?: Date | null;
  paidWeeklyOffs?: boolean;
  paidHolidays?: boolean;
  noticeWaived: boolean;
  updatedById: Types.ObjectId | null;
  updatedAt: Date | null;
}

const str = { type: String, default: null };
const addressSchema = new Schema({ line1: String, city: String, state: String, pin: String, landmark: String }, { _id: false });
const previousJobSchema = new Schema({ employer: { type: String, required: true }, role: String, years: { type: Number, default: null } }, { _id: false });
const employeeProfileSchema = new Schema<EmployeeProfileDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    employeeCode: str,
    joiningDate: str,
    probationEndsOn: str,
    confirmedOn: str,
    contractEndsOn: str,
    workState: str,
    gender: { type: String, enum: [...GENDERS, null], default: null },
    dateOfBirth: str,
    pan: str,
    uan: str,
    esiNumber: str,
    bankAccountName: str,
    bankAccountNumber: str,
    bankIfsc: str,
    alternateMobile: str,
    emergencyName: str,
    emergencyMobile: str,
    email: str,
    presentAddress: str,
    presentAddressParts: { type: addressSchema, default: null },
    addressSame: { type: Boolean, default: false },
    permanentAddressParts: { type: addressSchema, default: null },
    permanentAddress: str,
    qualification: str,
    course: str,
    passingYear: { type: Number, default: null },
    skills: str,
    previousJobs: { type: [previousJobSchema], default: [] },
    previousEmployer: str,
    previousRole: str,
    experienceYears: { type: Number, default: null },
    reportingManagerId: str,
    departmentId: str,
    pfMember: str,
    overtime: { type: new Schema({ type: { type: String, enum: ['COMPANY', 'CUSTOM', 'NONE'], default: 'COMPANY' }, ratePerHour: { type: Number, default: null }, graceMinutes: { type: Number, default: null }, stepMinutes: { type: Number, default: null } }, { _id: false }), default: () => ({ type: 'COMPANY' }) },
    status: { type: String, enum: EMPLOYEE_STATUSES, default: 'ACTIVE' },
    resignedOn: str,
    lastWorkingDay: str,
    exitReason: str,
    loginDisabledAt: { type: Date, default: null },
    sessionsInvalidBefore: { type: Date, default: null },
    paidWeeklyOffs: Boolean,
    paidHolidays: Boolean,
    noticeWaived: { type: Boolean, default: false },
    updatedById: { type: Schema.Types.ObjectId, default: null },
    updatedAt: { type: Date, default: null },
  },
  { collection: 'hr_employees' },
);
employeeProfileSchema.index({ tenantId: 1, userId: 1 }, { unique: true });
employeeProfileSchema.index(
  { tenantId: 1, employeeCode: 1 },
  { unique: true, partialFilterExpression: { employeeCode: { $type: 'string' } } },
);

export const EmployeeProfileModel: Model<EmployeeProfileDoc> =
  (mongoose.models['EmployeeProfile'] as Model<EmployeeProfileDoc>) ??
  mongoose.model<EmployeeProfileDoc>('EmployeeProfile', employeeProfileSchema);

export interface HrAuditDoc {
  tenantId: string;
  at: Date;
  actorId: Types.ObjectId | null;
  entity: string;
  entityId: string;
  action: string;
  before: unknown;
  after: unknown;
  note: string | null;
}

const hrAuditSchema = new Schema<HrAuditDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    at: { type: Date, required: true },
    actorId: { type: Schema.Types.ObjectId, default: null },
    entity: { type: String, required: true },
    entityId: { type: String, required: true },
    action: { type: String, required: true },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    note: { type: String, default: null },
  },
  { collection: 'hr_audit', minimize: false },
);
hrAuditSchema.index({ tenantId: 1, at: -1 });
hrAuditSchema.index({ tenantId: 1, entity: 1, entityId: 1, at: -1 });

export const HrAuditModel: Model<HrAuditDoc> =
  (mongoose.models['HrAudit'] as Model<HrAuditDoc>) ?? mongoose.model<HrAuditDoc>('HrAudit', hrAuditSchema);

export interface EmployeeDocumentDoc {
  tenantId: string;
  userId: Types.ObjectId;
  /** The master list entry; null on files from before it. */
  typeId?: Types.ObjectId | null;
  typeName?: string;
  customName?: string | null;
  number?: string | null;
  type?: (typeof HR_DOCUMENT_TYPES)[number] | null;
  label: string;
  publicId: string;
  format: string;
  bytes: number;
  resourceType: 'image' | 'raw' | null;
  uploadedById: Types.ObjectId | null;
  uploadedAt: Date;
}

const employeeDocumentSchema = new Schema<EmployeeDocumentDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    typeId: { type: Schema.Types.ObjectId, default: null },
    typeName: { type: String, default: '' },
    customName: { type: String, default: null },
    number: { type: String, default: null },
    type: { type: String, enum: [...HR_DOCUMENT_TYPES, null], default: null },
    label: { type: String, required: true },
    publicId: { type: String, required: true },
    format: { type: String, required: true },
    bytes: { type: Number, required: true },
    resourceType: { type: String, enum: ['image', 'raw', null], default: null },
    uploadedById: { type: Schema.Types.ObjectId, default: null },
    uploadedAt: { type: Date, required: true },
  },
  { collection: 'hr_employee_documents' },
);
employeeDocumentSchema.index({ tenantId: 1, userId: 1, uploadedAt: -1 });
employeeDocumentSchema.index({ tenantId: 1, publicId: 1 }, { unique: true });

export const EmployeeDocumentModel: Model<EmployeeDocumentDoc> =
  (mongoose.models['EmployeeDocument'] as Model<EmployeeDocumentDoc>) ??
  mongoose.model<EmployeeDocumentDoc>('EmployeeDocument', employeeDocumentSchema);

export interface HrDocTypeDoc {
  tenantId: string;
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

const hrDocTypeSchema = new Schema<HrDocTypeDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    name: { type: String, required: true, trim: true },
    hasNumber: { type: Boolean, default: false },
    numberLabel: { type: String, default: null },
    numberPattern: { type: String, default: null },
    minImages: { type: Number, default: 0 },
    maxImages: { type: Number, default: 1 },
    required: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    custom: { type: Boolean, default: false },
    order: { type: Number, default: 50 },
  },
  { collection: 'hr_document_types' },
);
hrDocTypeSchema.index({ tenantId: 1, order: 1 });

export const HrDocTypeModel: Model<HrDocTypeDoc> =
  (mongoose.models['HrDocType'] as Model<HrDocTypeDoc>) ?? mongoose.model<HrDocTypeDoc>('HrDocType', hrDocTypeSchema);
