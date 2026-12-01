import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { REGULARIZATION_STATUSES } from '@vastu/contracts';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

/** A person asking to correct one day's punch; a lead or HR decides. */
export interface RegularizationDoc {
  tenantId: string;
  userId: Types.ObjectId;
  date: string;
  inAt: Date;
  outAt: Date | null;
  reason: string;
  status: (typeof REGULARIZATION_STATUSES)[number];
  before: { inAt: Date | null; outAt: Date | null };
  decidedById: Types.ObjectId | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  createdAt: Date;
}

const regularizationSchema = new Schema<RegularizationDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    date: { type: String, required: true },
    inAt: { type: Date, required: true },
    outAt: { type: Date, default: null },
    reason: { type: String, required: true },
    status: { type: String, enum: REGULARIZATION_STATUSES, default: 'PENDING' },
    before: { inAt: { type: Date, default: null }, outAt: { type: Date, default: null } },
    decidedById: { type: Schema.Types.ObjectId, default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: null },
    createdAt: { type: Date, required: true },
  },
  { collection: 'hr_regularizations' },
);
regularizationSchema.index({ tenantId: 1, userId: 1, status: 1, createdAt: -1 });
// At most one pending request per person per day.
regularizationSchema.index(
  { tenantId: 1, userId: 1, date: 1 },
  { unique: true, partialFilterExpression: { status: 'PENDING' } },
);

export const RegularizationModel: Model<RegularizationDoc> =
  (mongoose.models['HrRegularization'] as Model<RegularizationDoc>) ??
  mongoose.model<RegularizationDoc>('HrRegularization', regularizationSchema);
