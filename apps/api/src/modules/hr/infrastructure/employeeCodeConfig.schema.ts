import mongoose, { Schema, type Model } from 'mongoose';

/** One document: how new employee codes are made. */
export interface EmployeeCodeConfigDoc {
  key: 'config';
  prefix: string;
  width: number;
}

const schema = new Schema<EmployeeCodeConfigDoc>(
  {
    key: { type: String, required: true, unique: true },
    prefix: { type: String, required: true },
    width: { type: Number, required: true },
  },
  { collection: 'hr_code_config' },
);

export const EmployeeCodeConfigModel: Model<EmployeeCodeConfigDoc> =
  (mongoose.models['HrCodeConfig'] as Model<EmployeeCodeConfigDoc>) ??
  mongoose.model<EmployeeCodeConfigDoc>('HrCodeConfig', schema);
