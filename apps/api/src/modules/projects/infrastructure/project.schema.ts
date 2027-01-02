import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { DESIGN_STAGES, PROJECT_STAGES, PROJECT_STEPS } from '@vastu/contracts';
import type { HandoverReview } from '../domain/project.entity.js';

export interface ProjectDoc {
  name: string;
  orderNumber?: string | null;
  customerId: Types.ObjectId;
  leadId: Types.ObjectId | null;
  wonLeadId: Types.ObjectId | null;
  salesBrief?: import('@vastu/contracts').SalesBriefDto;
  siteAddress: string | null;
  value: number | null;
  stage: (typeof PROJECT_STAGES)[number];
  step: (typeof PROJECT_STEPS)[number] | null;
  stepLate: boolean;
  designStage: (typeof DESIGN_STAGES)[number];
  projectTypeId: string | null;
  designerId: Types.ObjectId | null;
  memberIds: Types.ObjectId[];
  leadIds: Types.ObjectId[];
  pendingMemberIds: Types.ObjectId[];
  paymentClearedAt: Date | null;
  createdById: Types.ObjectId | null;
  closedAt: Date | null;
  review: HandoverReview | null;
  createdAt: Date;
}

const schema = new Schema<ProjectDoc>(
  {
    orderNumber: { type: String, trim: true, maxlength: 64 },
    name: { type: String, required: true, trim: true },
    customerId: { type: Schema.Types.ObjectId, required: true, index: true },
    leadId: { type: Schema.Types.ObjectId, default: null, index: true },
    wonLeadId: { type: Schema.Types.ObjectId, default: null },
    salesBrief: {
      type: new Schema(
        { requirements: String, commitments: String, deliveryDate: String },
        { _id: false },
      ),
      default: undefined,
    },
    siteAddress: { type: String, default: null },
    value: { type: Number, default: null, min: 0 },
    stage: { type: String, enum: PROJECT_STAGES, required: true, default: 'DESIGN' },
    step: { type: String, enum: [...PROJECT_STEPS, null], default: null },
    stepLate: { type: Boolean, default: false },
    designStage: { type: String, enum: DESIGN_STAGES, required: true, default: 'NOT_STARTED' },
    projectTypeId: { type: String, default: null },
    designerId: { type: Schema.Types.ObjectId, default: null, index: true },
    memberIds: { type: [Schema.Types.ObjectId], default: [], index: true },
    leadIds: { type: [Schema.Types.ObjectId], default: [] },
    pendingMemberIds: { type: [Schema.Types.ObjectId], default: [] },
    paymentClearedAt: { type: Date, default: null },
    createdById: { type: Schema.Types.ObjectId, default: null },
    closedAt: { type: Date, default: null },
    review: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);
// One auto-created project per won lead — this is what makes the creation idempotent. Manual
// projects leave it null, so a customer (or a lead) can have any number of them.
schema.index(
  { wonLeadId: 1 },
  { unique: true, partialFilterExpression: { wonLeadId: { $type: 'objectId' } } },
);
// Unnumbered projects can coexist. Preserve the entered casing and leading zeros.
schema.index(
  { orderNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { orderNumber: { $type: 'string' } },
    collation: { locale: 'en', strength: 2 },
  },
);
schema.index({ stage: 1, createdAt: -1 });

export const ProjectModel: Model<ProjectDoc> =
  (mongoose.models['Project'] as Model<ProjectDoc>) ??
  mongoose.model<ProjectDoc>('Project', schema);
