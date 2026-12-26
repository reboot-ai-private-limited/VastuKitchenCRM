import mongoose, { Schema, type Model } from 'mongoose';
import { LOCATION_TYPES, MASTER_KINDS, type MasterKind, CUT_TYPES, type CutType, UNIT_FAMILIES, type UnitFamily } from '@vastu/contracts';

export interface MasterDoc {
  kind: MasterKind;
  name: string;
  /** Lower-cased name (within a warehouse for a location): the uniqueness key. */
  key: string;
  shortName: string | null;
  address: string | null;
  percent: number | null;
  gstin: string | null;
  phone: string | null;
  warehouseId: string | null;
  parentId?: string | null;
  locationType: (typeof LOCATION_TYPES)[number] | null;
  cutType?: CutType | null | undefined;
  family?: UnitFamily | null | undefined;
  factor?: number | null | undefined;
  archived: boolean;
  updatedAt: Date;
  createdAt: Date;
}

const schema = new Schema<MasterDoc>(
  {
    kind: { type: String, enum: MASTER_KINDS, required: true },
    name: { type: String, required: true },
    key: { type: String, required: true },
    shortName: { type: String, default: null },
    address: { type: String, default: null },
    percent: { type: Number, default: null },
    gstin: { type: String, default: null },
    phone: { type: String, default: null },
    warehouseId: { type: String, default: null },
    parentId: { type: String, default: null },
    locationType: { type: String, enum: LOCATION_TYPES, default: null },
    cutType: { type: String, enum: [...CUT_TYPES, null], default: null },
    family: { type: String, enum: [...UNIT_FAMILIES, null], default: null },
    factor: { type: Number, default: null },
    archived: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'inventory_masters' },
);
schema.index({ kind: 1, key: 1 }, { unique: true });
schema.index({ kind: 1, warehouseId: 1 });

export const MasterModel: Model<MasterDoc> =
  (mongoose.models['InventoryMaster'] as Model<MasterDoc> | undefined) ??
  mongoose.model<MasterDoc>('InventoryMaster', schema);
