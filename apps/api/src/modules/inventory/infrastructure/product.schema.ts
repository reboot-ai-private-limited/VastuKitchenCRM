import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { MOVE_TYPES, type MoveType, SIZE_UNITS, type SizeUnit } from '@vastu/contracts';

export interface ImageRefDoc {
  publicId: string;
  width: number | null;
  height: number | null;
  bytes: number | null;
}
const imageRef = {
  type: { publicId: String, width: Number, height: Number, bytes: Number },
  default: null,
  _id: false,
} as const;

export interface VariantDoc {
  _id: Types.ObjectId;
  code: string;
  brandId: string | null;
  size: string | null;
  color: string | null;
  dimension: string | null;
  packs?: { unitId: string; size: number }[] | undefined;
  thickness?: number | null | undefined;
  height?: number | null | undefined;
  sizeUnit?: SizeUnit | null | undefined;
  length: number | null;
  width?: number | null;
  salePrice: number | null;
  costPrice: number | null;
  image: ImageRefDoc | null;
  archived: boolean;
}

export interface ProductDoc {
  name: string;
  categoryId: string | null;
  unitId: string | null;
  gstId: string | null;
  vendorId: string | null;
  minLevel: number;
  salePrice: number | null;
  costPrice: number | null;
  image: ImageRefDoc | null;
  archived: boolean;
  canBeCut: boolean;
  cutType?: 'LENGTH' | 'SHEET';
  priceUnitId?: string | null | undefined;
  cutRule?: 'UNIT' | 'NONE' | 'LENGTH' | 'SHEET';
  variants: VariantDoc[];
  /** The old Stocks item this product came from (one-off migration); never read by the app. */
  legacyItemId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const variantSchema = new Schema<VariantDoc>({
  code: { type: String, required: true },
  brandId: { type: String, default: null },
  size: { type: String, default: null },
  color: { type: String, default: null },
  dimension: { type: String, default: null },
  packs: { type: [{ _id: false, unitId: { type: String, required: true }, size: { type: Number, required: true } }], default: [] },
  thickness: { type: Number, default: null },
  height: { type: Number, default: null },
  sizeUnit: { type: String, enum: SIZE_UNITS, default: 'ft' },
  length: { type: Number, default: null },
  width: { type: Number, default: null },
  salePrice: { type: Number, default: null },
  costPrice: { type: Number, default: null },
  image: imageRef,
  archived: { type: Boolean, default: false },
});

const productSchema = new Schema<ProductDoc>(
  {
    name: { type: String, required: true },
    categoryId: { type: String, default: null },
    unitId: { type: String, default: null },
    gstId: { type: String, default: null },
    vendorId: { type: String, default: null },
    minLevel: { type: Number, default: 0 },
    salePrice: { type: Number, default: null },
    costPrice: { type: Number, default: null },
    image: imageRef,
    archived: { type: Boolean, default: false },
    canBeCut: { type: Boolean, default: false },
    cutType: { type: String, enum: ['LENGTH', 'SHEET'], default: 'LENGTH' },
    priceUnitId: { type: String, default: null },
    cutRule: { type: String, enum: ['UNIT', 'NONE', 'LENGTH', 'SHEET'] },
    variants: { type: [variantSchema], default: [] },
    legacyItemId: { type: String },
  },
  { timestamps: true, collection: 'inventory_products' },
);
// A code is unique across every product (multikey unique index).
productSchema.index({ 'variants.code': 1 }, { unique: true });
productSchema.index({ archived: 1, name: 1 });
productSchema.index({ categoryId: 1 });

export const ProductModel: Model<ProductDoc> =
  (mongoose.models['InventoryProduct'] as Model<ProductDoc> | undefined) ??
  mongoose.model<ProductDoc>('InventoryProduct', productSchema);

/** How much of one variant sits in one location. Only real (internal) locations have a row. */
export interface QuantDoc {
  variantId: string;
  locationId: string;
  qty: number;
  /** Part of `qty` promised to confirmed sales orders. */
  reserved: number;
}
const quantSchema = new Schema<QuantDoc>(
  {
    variantId: { type: String, required: true },
    locationId: { type: String, required: true },
    qty: { type: Number, required: true, default: 0, min: 0 },
    reserved: { type: Number, required: true, default: 0, min: 0 },
  },
  { collection: 'inventory_quants', versionKey: false },
);
quantSchema.index({ variantId: 1, locationId: 1 }, { unique: true });
quantSchema.index({ locationId: 1 });

export const QuantModel: Model<QuantDoc> =
  (mongoose.models['InventoryQuant'] as Model<QuantDoc> | undefined) ??
  mongoose.model<QuantDoc>('InventoryQuant', quantSchema);

/** The ledger. Every change of stock is one line here; lines are never edited or removed. */
export interface MoveDoc {
  productId: string;
  variantId: string;
  type: MoveType;
  qty: number;
  fromLocationId: string | null;
  toLocationId: string | null;
  balanceAfter: number;
  note: string | null;
  byId: string | null;
  at: Date;
  requestId: string | null;
}
const moveSchema = new Schema<MoveDoc>(
  {
    productId: { type: String, required: true },
    variantId: { type: String, required: true },
    type: { type: String, enum: MOVE_TYPES, required: true },
    qty: { type: Number, required: true },
    fromLocationId: { type: String, default: null },
    toLocationId: { type: String, default: null },
    balanceAfter: { type: Number, required: true },
    note: { type: String, default: null },
    byId: { type: String, default: null },
    at: { type: Date, required: true },
    requestId: { type: String, default: null },
  },
  { collection: 'inventory_moves', versionKey: false },
);
moveSchema.index({ productId: 1, at: -1 });
moveSchema.index({ variantId: 1, at: -1 });
moveSchema.index({ at: -1 });
moveSchema.index(
  { requestId: 1 },
  { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } },
);

export const MoveModel: Model<MoveDoc> =
  (mongoose.models['InventoryMove'] as Model<MoveDoc> | undefined) ??
  mongoose.model<MoveDoc>('InventoryMove', moveSchema);
