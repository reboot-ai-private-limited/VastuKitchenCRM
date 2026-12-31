import mongoose, { Schema, type Model } from 'mongoose';
import { ATTENDANCE_TYPES, ROLE_NAMES } from '@vastu/contracts';

export interface UserDoc {
  name: string;
  phone: string;
  roleChangedAt?: Date;
  phoneChangedAt?: Date;
  phoneHistory?: { before: string; after: string | null; byId: string; at: Date }[];
  additionalPhones: string[];
  role: (typeof ROLE_NAMES)[number];
  permissionOverrides?: import('@vastu/contracts').PermissionOverrides;
  detailsOpen?: boolean;
  detailsHistory?: { open: boolean; byId: string; at: Date }[];
  rolePending?: boolean;
  customDesignation?: string | null;
  designationHistory?: { before: string; after: string; byId: string; at: Date }[];
  isLead: boolean;
  attendanceType: (typeof ATTENDANCE_TYPES)[number] | null;
  fixedSalary: number;
  employmentType: 'SALARIED' | 'CONTRACTUAL';
  payBasis: 'DAILY' | 'MONTHLY' | null;
  dailyRate: number;
  weeklyOff: string | null;
  passwordHash: string | null;
  active: boolean;
  onboarding: 'DRAFT' | null;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<UserDoc>(
  {
    name: { type: String, required: true, trim: true },
    // Left out when blank (a customer may have no number), so it is unique only among those that have one.
    phone: { type: String, set: (v: string) => v || undefined },
    roleChangedAt: Date,
    phoneChangedAt: Date,
    phoneHistory: {
      type: [new Schema({ before: String, after: String, byId: String, at: Date }, { _id: false })],
      default: undefined,
      select: false,
    },
    additionalPhones: { type: [String], default: [], index: true },
    role: { type: String, enum: ROLE_NAMES, required: true, index: true },
    permissionOverrides: { type: Schema.Types.Mixed, default: undefined },
    detailsOpen: Boolean,
    detailsHistory: {
      type: [new Schema({ open: Boolean, byId: String, at: Date }, { _id: false })],
      select: false,
      default: undefined,
    },
    rolePending: Boolean,
    customDesignation: { type: String, trim: true, maxlength: 100 },
    designationHistory: {
      type: [new Schema({ before: String, after: String, byId: String, at: Date }, { _id: false })],
      select: false,
      default: undefined,
    },
    isLead: { type: Boolean, default: false },
    attendanceType: { type: String, enum: [...ATTENDANCE_TYPES, null], default: null },
    fixedSalary: { type: Number, default: 0, min: 0 },
    employmentType: { type: String, enum: ['SALARIED', 'CONTRACTUAL'], default: 'SALARIED' },
    payBasis: { type: String, enum: ['DAILY', 'MONTHLY', null], default: null },
    dailyRate: { type: Number, default: 0, min: 0 },
    weeklyOff: { type: String, default: null },
    passwordHash: { type: String, default: null },
    active: { type: Boolean, default: true },
    onboarding: { type: String, enum: ['DRAFT', null], default: null },
  },
  { timestamps: true },
);

schema.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });

export const UserModel: Model<UserDoc> =
  (mongoose.models['User'] as Model<UserDoc>) ?? mongoose.model<UserDoc>('User', schema);
