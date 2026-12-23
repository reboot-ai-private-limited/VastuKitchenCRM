import { RETURN_KINDS, type ReturnKind, type ReturnStatus } from '@vastu/contracts';
import mongoose, { Schema, type Model } from 'mongoose';
import type { ReturnLine } from '../domain/return.entity.js';

export interface StockReturnDoc {
  number: string;
  kind: ReturnKind;
  status: ReturnStatus;
  orderId: string;
  orderNumber: string;
  partyId: string | null;
  partyName: string;
  projectId: string | null;
  lines: ReturnLine[];
  reason: string | null;
  replacementId: string | null;
  replacementNumber: string | null;
  requestId?: string;
  byId: string;
  at: Date;
  cancelledById: string | null;
  cancelledAt: Date | null;
}

const lineSchema = new Schema<ReturnLine>(
  {
    productId: { type: String, required: true },
    variantId: { type: String, required: true },
    quantity: { type: Number, required: true },
    damaged: { type: Number, default: 0 },
    locationId: { type: String, default: null },
  },
  { _id: false },
);

const returnSchema = new Schema<StockReturnDoc>(
  {
    number: { type: String, required: true, unique: true },
    kind: { type: String, enum: RETURN_KINDS, required: true },
    status: { type: String, enum: ['DONE', 'CANCELLED'], default: 'DONE' },
    orderId: { type: String, required: true },
    orderNumber: { type: String, required: true },
    partyId: { type: String, default: null },
    partyName: { type: String, required: true },
    projectId: { type: String, default: null },
    lines: { type: [lineSchema], default: [] },
    reason: { type: String, default: null },
    replacementId: { type: String, default: null },
    replacementNumber: { type: String, default: null },
    requestId: { type: String },
    byId: { type: String, required: true },
    at: { type: Date, required: true },
    cancelledById: { type: String, default: null },
    cancelledAt: { type: Date, default: null },
  },
  { collection: 'inventory_returns' },
);
returnSchema.index({ kind: 1, orderId: 1 });
returnSchema.index({ kind: 1, at: -1 });
returnSchema.index({ requestId: 1 }, { unique: true, sparse: true });

export const StockReturnModel: Model<StockReturnDoc> =
  (mongoose.models['InventoryReturn'] as Model<StockReturnDoc> | undefined) ??
  mongoose.model<StockReturnDoc>('InventoryReturn', returnSchema);

/** Held while one return of an order is being checked and written. A crash frees it after a minute. */
const lockSchema = new Schema<{ _id: string; at: Date }>(
  { _id: { type: String, required: true }, at: { type: Date, required: true, expires: 60 } },
  { collection: 'inventory_return_locks' },
);

export const ReturnLockModel: Model<{ _id: string; at: Date }> =
  (mongoose.models['InventoryReturnLock'] as Model<{ _id: string; at: Date }> | undefined) ??
  mongoose.model<{ _id: string; at: Date }>('InventoryReturnLock', lockSchema);
