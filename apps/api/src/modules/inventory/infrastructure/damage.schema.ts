import { DAMAGE_REASONS, type DamageReason } from '@vastu/contracts';
import mongoose, { Schema, type Model } from 'mongoose';
import type { ImageRef } from '../domain/product.entity.js';

export interface DamageDoc {
  productId: string;
  variantId: string;
  locationId: string;
  quantity: number;
  reason: DamageReason;
  note: string | null;
  photo: ImageRef | null;
  unitCost: number | null;
  requestId?: string;
  byId: string;
  at: Date;
  undoneAt: Date | null;
  undoneById: string | null;
}

const damageSchema = new Schema<DamageDoc>(
  {
    productId: { type: String, required: true },
    variantId: { type: String, required: true },
    locationId: { type: String, required: true },
    quantity: { type: Number, required: true },
    reason: { type: String, enum: DAMAGE_REASONS, required: true },
    note: { type: String, default: null },
    photo: { type: Schema.Types.Mixed, default: null },
    unitCost: { type: Number, default: null },
    requestId: { type: String },
    byId: { type: String, required: true },
    at: { type: Date, required: true },
    undoneAt: { type: Date, default: null },
    undoneById: { type: String, default: null },
  },
  { collection: 'inventory_damages' },
);
damageSchema.index({ at: -1 });
damageSchema.index({ requestId: 1 }, { unique: true, sparse: true });

export const DamageModel: Model<DamageDoc> =
  (mongoose.models['InventoryDamage'] as Model<DamageDoc> | undefined) ??
  mongoose.model<DamageDoc>('InventoryDamage', damageSchema);
