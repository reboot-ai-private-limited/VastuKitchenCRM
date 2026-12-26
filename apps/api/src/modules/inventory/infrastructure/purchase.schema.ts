import type { OrderChargeInputDto } from '@vastu/contracts';
import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { ORDER_SOURCES, PO_STATUSES, type OrderSource, type PoCustomerDto } from '@vastu/contracts';

export interface PoLineDoc {
  _id: Types.ObjectId;
  productId: string;
  variantId: string;
  quantity: number;
  receivedQuantity: number;
  unitPrice: number;
  gstPercent: number;
  per?: number | undefined;
  perName?: string | null | undefined;
  entry?: { name: string; size: number } | null | undefined;
}
export interface PurchaseOrderDoc {
  number: string;
  /** Missing on orders from before charges. */
  charges?: OrderChargeInputDto[];
  vendorId: string;
  status: (typeof PO_STATUSES)[number];
  expectedDate: string | null;
  note: string | null;
  lines: PoLineDoc[];
  createdById: string | null;
  salesOrderId: string | null;
  source?: OrderSource;
  customer: PoCustomerDto | null;
  projectId: string | null;
  confirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const lineSchema = new Schema<PoLineDoc>({
  productId: { type: String, required: true },
  variantId: { type: String, required: true },
  quantity: { type: Number, required: true },
  receivedQuantity: { type: Number, default: 0 },
  unitPrice: { type: Number, required: true },
  gstPercent: { type: Number, required: true },
  per: { type: Number, default: 1 },
  perName: { type: String, default: null },
  entry: { type: { _id: false, name: String, size: Number }, default: null },
});
export const chargeSchema = new Schema<OrderChargeInputDto>(
  {
    label: { type: String, required: true },
    amount: { type: Number, required: true },
    gstPercent: { type: Number, default: 0 },
  },
  { _id: false },
);
const poSchema = new Schema<PurchaseOrderDoc>(
  {
    number: { type: String, required: true, unique: true },
    vendorId: { type: String, required: true },
    status: { type: String, enum: PO_STATUSES, required: true, default: 'QUOTATION' },
    expectedDate: { type: String, default: null },
    note: { type: String, default: null },
    lines: { type: [lineSchema], default: [] },
    charges: { type: [chargeSchema], default: [] },
    createdById: { type: String, default: null },
    salesOrderId: { type: String, default: null },
    source: { type: String, enum: ORDER_SOURCES, default: 'MANUAL' },
    customer: { type: { id: String, name: String, phone: String }, default: null, _id: false },
    projectId: { type: String, default: null },
    confirmedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'inventory_purchase_orders' },
);
poSchema.index({ status: 1, createdAt: -1 });
poSchema.index({ vendorId: 1 });
poSchema.index({ 'lines.variantId': 1, status: 1 });

export const PurchaseOrderModel: Model<PurchaseOrderDoc> =
  (mongoose.models['InventoryPurchaseOrder'] as Model<PurchaseOrderDoc> | undefined) ??
  mongoose.model<PurchaseOrderDoc>('InventoryPurchaseOrder', poSchema);

export interface ReceiptLineDoc {
  _id: Types.ObjectId;
  productId: string;
  variantId: string;
  expected: number;
  received: number;
}
export interface ReceiptDoc {
  number: string;
  poId: string;
  status: 'READY' | 'DONE' | 'CANCELLED';
  lines: ReceiptLineDoc[];
  locationId: string | null;
  doneAt: Date | null;
  doneById: string | null;
  createdAt: Date;
}
const receiptLine = new Schema<ReceiptLineDoc>({
  productId: { type: String, required: true },
  variantId: { type: String, required: true },
  expected: { type: Number, required: true },
  received: { type: Number, default: 0 },
});
const receiptSchema = new Schema<ReceiptDoc>(
  {
    number: { type: String, required: true, unique: true },
    poId: { type: String, required: true },
    status: { type: String, enum: ['READY', 'DONE', 'CANCELLED'], default: 'READY' },
    lines: { type: [receiptLine], default: [] },
    locationId: { type: String, default: null },
    doneAt: { type: Date, default: null },
    doneById: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'inventory_receipts' },
);
receiptSchema.index({ poId: 1 });
receiptSchema.index({ status: 1, createdAt: -1 });

export const ReceiptModel: Model<ReceiptDoc> =
  (mongoose.models['InventoryReceipt'] as Model<ReceiptDoc> | undefined) ??
  mongoose.model<ReceiptDoc>('InventoryReceipt', receiptSchema);

/** One row per document series and year: the next number to give out. */
export interface CounterDoc {
  _id: string;
  seq: number;
}
const counterSchema = new Schema<CounterDoc>(
  { _id: String, seq: { type: Number, default: 0 } },
  { collection: 'inventory_counters', versionKey: false },
);
export const CounterModel: Model<CounterDoc> =
  (mongoose.models['InventoryCounter'] as Model<CounterDoc> | undefined) ??
  mongoose.model<CounterDoc>('InventoryCounter', counterSchema);
