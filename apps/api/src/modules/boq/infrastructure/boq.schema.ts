import type { BoxSize } from '@vastu/contracts';
import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { BOQ_GROUPS } from '@vastu/contracts';

export interface BoqDoc {
  _id: Types.ObjectId;
  projectId: Types.ObjectId;
  lines: {
    variantId: string;
    cutTo?: BoxSize | null;
    cutUnits?: number | null;
    /** Read only: how a size was kept before `cutTo`. */
    cutLength?: number | null;
    cutWidth?: number | null;
    group: (typeof BOQ_GROUPS)[number];
    quantity: number;
    discountPercent: number;
    freeQuantity: number;
    note: string | null;
  }[];
  orders: { salesOrderId: string | null; purchaseOrderIds: string[]; createdAt: Date } | null;
  updatedById: Types.ObjectId | null;
  updatedAt: Date | null;
}

const lineSchema = new Schema(
  {
    variantId: { type: String, required: true },
    cutTo: { type: Schema.Types.Mixed, default: null },
    cutUnits: { type: Number, default: null },
    cutLength: { type: Number, default: null },
    cutWidth: { type: Number, default: null },
    group: { type: String, enum: BOQ_GROUPS, default: 'MATERIAL' },
    quantity: { type: Number, required: true },
    discountPercent: { type: Number, default: 0 },
    freeQuantity: { type: Number, default: 0 },
    note: { type: String, default: null },
  },
  { _id: false },
);

const boqSchema = new Schema<BoqDoc>(
  {
    projectId: { type: Schema.Types.ObjectId, required: true, unique: true },
    lines: { type: [lineSchema], default: [] },
    orders: {
      type: new Schema(
        {
          salesOrderId: { type: String, default: null },
          purchaseOrderIds: { type: [String], default: [] },
          createdAt: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    updatedById: { type: Schema.Types.ObjectId, default: null },
    updatedAt: { type: Date, default: null },
  },
  { collection: 'project_boq' },
);

export const BoqModel: Model<BoqDoc> =
  (mongoose.models['ProjectBoq'] as Model<BoqDoc> | undefined) ??
  mongoose.model<BoqDoc>('ProjectBoq', boqSchema);
