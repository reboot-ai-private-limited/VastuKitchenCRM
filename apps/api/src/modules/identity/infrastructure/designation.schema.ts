import mongoose, { Schema, type Model } from 'mongoose';
import { STAFF_ROLES } from '@vastu/contracts';

export interface DesignationDoc {
  name: string;
  /** Lower-cased name; the unique key, so "receptionist" and "Receptionist" cannot both exist. */
  nameKey: string;
  active: boolean;
  role: string | null;
}

const schema = new Schema<DesignationDoc>(
  {
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true, unique: true },
    active: { type: Boolean, default: true },
    role: { type: String, enum: [...STAFF_ROLES, null], default: null },
  },
  { timestamps: true },
);

export const DesignationModel: Model<DesignationDoc> =
  (mongoose.models['Designation'] as Model<DesignationDoc>) ??
  mongoose.model<DesignationDoc>('Designation', schema);
