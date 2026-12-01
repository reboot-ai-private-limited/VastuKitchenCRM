import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { LEAVE_ACCRUALS, LEAVE_ENTRY_KINDS, LEAVE_REQUEST_STATUSES } from '@vastu/contracts';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

/** Leave types, the leave ledger and leave requests (ADR-0013, Phase 3). */

export interface LeaveTypeDoc {
  tenantId: string;
  code: string;
  name: string;
  paid: boolean;
  accrual: (typeof LEAVE_ACCRUALS)[number];
  accrualDays: number;
  proRataOnJoin: boolean;
  carryForwardMax: number | null;
  encashUnused: boolean;
  encashOnExit: boolean;
  halfDayAllowed: boolean;
  countOffDays: boolean;
  usableOnProbation: boolean;
  allowNegative: boolean;
  employmentTypes: string[];
  active: boolean;
}

const leaveTypeSchema = new Schema<LeaveTypeDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    code: { type: String, required: true },
    name: { type: String, required: true },
    paid: { type: Boolean, required: true },
    accrual: { type: String, enum: LEAVE_ACCRUALS, required: true },
    accrualDays: { type: Number, default: 0 },
    proRataOnJoin: { type: Boolean, default: true },
    carryForwardMax: { type: Number, default: null },
    encashUnused: { type: Boolean, default: false },
    encashOnExit: { type: Boolean, default: false },
    halfDayAllowed: { type: Boolean, default: true },
    countOffDays: { type: Boolean, default: false },
    usableOnProbation: { type: Boolean, default: true },
    allowNegative: { type: Boolean, default: false },
    employmentTypes: { type: [String], default: [] },
    active: { type: Boolean, default: true },
  },
  { collection: 'hr_leave_types' },
);
leaveTypeSchema.index({ tenantId: 1, code: 1 }, { unique: true });
export const LeaveTypeModel: Model<LeaveTypeDoc> =
  (mongoose.models['HrLeaveType'] as Model<LeaveTypeDoc>) ?? mongoose.model<LeaveTypeDoc>('HrLeaveType', leaveTypeSchema);

export interface LeaveEntryDoc {
  tenantId: string;
  userId: Types.ObjectId;
  typeCode: string;
  date: string;
  kind: (typeof LEAVE_ENTRY_KINDS)[number];
  days: number;
  key: string | null;
  note: string;
  byId: Types.ObjectId | null;
  at: Date;
}

const leaveEntrySchema = new Schema<LeaveEntryDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    typeCode: { type: String, required: true },
    date: { type: String, required: true },
    kind: { type: String, enum: LEAVE_ENTRY_KINDS, required: true },
    days: { type: Number, required: true },
    key: { type: String, default: null },
    note: { type: String, default: '' },
    byId: { type: Schema.Types.ObjectId, default: null },
    at: { type: Date, required: true },
  },
  { collection: 'hr_leave_entries' },
);
leaveEntrySchema.index({ tenantId: 1, userId: 1, date: 1 });
// A credit, a year end or a request's use is written once, however often balances are read.
leaveEntrySchema.index({ tenantId: 1, userId: 1, typeCode: 1, key: 1 }, { unique: true, partialFilterExpression: { key: { $type: 'string' } } });
export const LeaveEntryModel: Model<LeaveEntryDoc> =
  (mongoose.models['HrLeaveEntry'] as Model<LeaveEntryDoc>) ?? mongoose.model<LeaveEntryDoc>('HrLeaveEntry', leaveEntrySchema);

export interface LeaveRequestDoc {
  tenantId: string;
  userId: Types.ObjectId;
  typeCode: string;
  from: string;
  to: string;
  halfDay: boolean;
  dates: string[];
  days: number;
  reason: string;
  status: (typeof LEAVE_REQUEST_STATUSES)[number];
  decidedById: Types.ObjectId | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  createdAt: Date;
}

const leaveRequestSchema = new Schema<LeaveRequestDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    typeCode: { type: String, required: true },
    from: { type: String, required: true },
    to: { type: String, required: true },
    halfDay: { type: Boolean, default: false },
    dates: { type: [String], default: [] },
    days: { type: Number, required: true },
    reason: { type: String, required: true },
    status: { type: String, enum: LEAVE_REQUEST_STATUSES, default: 'PENDING' },
    decidedById: { type: Schema.Types.ObjectId, default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: null },
    createdAt: { type: Date, required: true },
  },
  { collection: 'hr_leave_requests' },
);
leaveRequestSchema.index({ tenantId: 1, userId: 1, status: 1, from: 1 });
leaveRequestSchema.index({ tenantId: 1, status: 1, from: 1, to: 1 });
export const LeaveRequestModel: Model<LeaveRequestDoc> =
  (mongoose.models['HrLeaveRequest'] as Model<LeaveRequestDoc>) ?? mongoose.model<LeaveRequestDoc>('HrLeaveRequest', leaveRequestSchema);
