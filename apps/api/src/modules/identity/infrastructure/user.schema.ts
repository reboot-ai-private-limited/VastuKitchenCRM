import mongoose, { Schema, type Model } from 'mongoose';
import { ATTENDANCE_TYPES, ROLE_NAMES } from '@vastu/contracts';

export interface UserDoc {
  name: string;
  phone: string;
  additionalPhones: string[];
  role: (typeof ROLE_NAMES)[number];
  isLead: boolean;
  designation: string | null;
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
    phone: { type: String, required: true, unique: true },
    additionalPhones: { type: [String], default: [], index: true },
    role: { type: String, enum: ROLE_NAMES, required: true, index: true },
    isLead: { type: Boolean, default: false },
    designation: { type: String, default: null },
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

export const UserModel: Model<UserDoc> =
  (mongoose.models['User'] as Model<UserDoc>) ?? mongoose.model<UserDoc>('User', schema);
