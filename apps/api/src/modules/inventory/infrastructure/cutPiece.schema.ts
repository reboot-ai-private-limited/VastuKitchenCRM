import { CUT_PIECE_SOURCES, CUT_PIECE_STATUSES, SIZE_UNITS } from '@vastu/contracts';
import mongoose, { Schema, type Model } from 'mongoose';
import type { CutPiece } from '../domain/cutPiece.entity.js';

export type CutPieceDoc = Omit<CutPiece, 'id'>;

const text = { type: String, default: null };
const cutPieceSchema = new Schema<CutPieceDoc>(
  {
    code: { type: String, required: true, unique: true },
    batchId: { type: String, required: true },
    productId: { type: String, required: true },
    variantId: { type: String, required: true },
    length: { type: Number, required: true },
    originalLength: { type: Number, required: true },
    width: { type: Number, default: null },
    originalWidth: { type: Number, default: null },
    height: { type: Number, default: null },
    originalHeight: { type: Number, default: null },
    unit: { type: String, enum: SIZE_UNITS, default: 'ft' },
    status: { type: String, enum: CUT_PIECE_STATUSES, default: 'AVAILABLE' },
    source: { type: String, enum: CUT_PIECE_SOURCES, required: true },
    locationId: { type: String, required: true },
    barLocationId: text,
    deliveryId: text,
    deliveryNumber: text,
    orderId: text,
    orderNumber: text,
    customerName: text,
    projectId: text,
    note: text,
    holdLineId: text,
    history: { type: [{ _id: false, kind: String, text: String, byId: String, at: Date }], default: [] },
    damaged: { type: Schema.Types.Mixed, default: null },
    byId: { type: String, required: true },
    at: { type: Date, required: true },
  },
  { collection: 'inventory_cut_pieces', versionKey: false },
);
cutPieceSchema.index({ status: 1, variantId: 1, length: 1 });
cutPieceSchema.index({ orderId: 1 });
cutPieceSchema.index({ batchId: 1 });
cutPieceSchema.index({ holdLineId: 1 });
cutPieceSchema.index({ at: -1 });
cutPieceSchema.index({ 'damaged.at': -1 }, { sparse: true });

export const CutPieceModel: Model<CutPieceDoc> =
  (mongoose.models['InventoryCutPiece'] as Model<CutPieceDoc> | undefined) ??
  mongoose.model<CutPieceDoc>('InventoryCutPiece', cutPieceSchema);
