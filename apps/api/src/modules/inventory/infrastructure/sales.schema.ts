import type { BoxSize } from '@vastu/contracts';
import type { OrderChargeInputDto } from '@vastu/contracts';
import { ORDER_SOURCES, type OrderSource } from '@vastu/contracts';
import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { SO_STATUSES } from '@vastu/contracts';

export interface SoLineDoc {
  _id: Types.ObjectId;
  productId: string;
  variantId: string;
  quantity: number;
  freeQuantity: number;
  deliveredQuantity: number;
  unitPrice: number;
  discountPercent: number;
  gstPercent: number;
  per?: number | undefined;
  perName?: string | null | undefined;
  entry?: { name: string; size: number } | null | undefined;
  cutTo?: BoxSize | null;
  cutUnits?: number | null;
  /** Read only: how a size was kept before `cutTo`. */
  cutLength?: number | null;
  cutUnit?: 'ft' | 'm' | 'in';
  cutWidth?: number | null;
}
export interface SalesOrderDoc {
  number: string;
  /** Missing on orders from before charges. */
  charges?: OrderChargeInputDto[];
  customer: { id: string | null; name: string; phone: string | null; address: string | null };
  projectId: string | null;
  source?: OrderSource;
  status: (typeof SO_STATUSES)[number];
  deliveryDate: string | null;
  note: string | null;
  lines: SoLineDoc[];
  createdById: string | null;
  confirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
import { chargeSchema } from './purchase.schema.js';

const lineSchema = new Schema<SoLineDoc>({
  productId: { type: String, required: true },
  variantId: { type: String, required: true },
  quantity: { type: Number, required: true },
  freeQuantity: { type: Number, default: 0 },
  deliveredQuantity: { type: Number, default: 0 },
  unitPrice: { type: Number, required: true },
  discountPercent: { type: Number, default: 0 },
  gstPercent: { type: Number, required: true },
  per: { type: Number, default: 1 },
  perName: { type: String, default: null },
  entry: { type: { _id: false, name: String, size: Number }, default: null },
  cutTo: { type: Schema.Types.Mixed, default: null },
  cutUnits: { type: Number, default: null },
  cutLength: { type: Number, default: null },
  cutUnit: { type: String, enum: ['ft', 'm', 'in'], default: 'ft' },
  cutWidth: { type: Number, default: null },
});
const soSchema = new Schema<SalesOrderDoc>(
  {
    number: { type: String, required: true, unique: true },
    customer: {
      type: { id: String, name: String, phone: String, address: String },
      required: true,
      _id: false,
    },
    projectId: { type: String, default: null },
    source: { type: String, enum: ORDER_SOURCES, default: 'MANUAL' },
    status: { type: String, enum: SO_STATUSES, default: 'QUOTATION' },
    deliveryDate: { type: String, default: null },
    note: { type: String, default: null },
    lines: { type: [lineSchema], default: [] },
    charges: { type: [chargeSchema], default: [] },
    createdById: { type: String, default: null },
    confirmedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'inventory_sales_orders' },
);
soSchema.index({ status: 1, createdAt: -1 });
soSchema.index({ projectId: 1 });
soSchema.index({ 'lines.variantId': 1, status: 1 });

export const SalesOrderModel: Model<SalesOrderDoc> =
  (mongoose.models['InventorySalesOrder'] as Model<SalesOrderDoc> | undefined) ??
  mongoose.model<SalesOrderDoc>('InventorySalesOrder', soSchema);

export interface DeliveryLineDoc {
  _id: Types.ObjectId;
  productId: string;
  variantId: string;
  expected: number;
  reservations: { locationId: string; quantity: number }[];
  delivered: number;
  cutTo?: BoxSize | null;
  cutUnits?: number | null;
  /** Read only: how a size was kept before `cutTo`. */
  cutLength?: number | null;
  cutWidth?: number | null;
}
export interface DeliveryDoc {
  number: string;
  soId: string;
  status: 'READY' | 'DONE' | 'CANCELLED';
  lines: DeliveryLineDoc[];
  doneAt: Date | null;
  doneById: string | null;
  early?: { reason: string; byId: string; at: Date } | null;
  createdAt: Date;
}
const deliveryLine = new Schema<DeliveryLineDoc>({
  productId: { type: String, required: true },
  variantId: { type: String, required: true },
  expected: { type: Number, required: true },
  reservations: {
    type: [new Schema({ locationId: String, quantity: Number }, { _id: false })],
    default: [],
  },
  delivered: { type: Number, default: 0 },
  cutTo: { type: Schema.Types.Mixed, default: null },
  cutUnits: { type: Number, default: null },
  cutLength: { type: Number, default: null },
  cutWidth: { type: Number, default: null },
});
const deliverySchema = new Schema<DeliveryDoc>(
  {
    number: { type: String, required: true, unique: true },
    soId: { type: String, required: true },
    status: { type: String, enum: ['READY', 'DONE', 'CANCELLED'], default: 'READY' },
    lines: { type: [deliveryLine], default: [] },
    doneAt: { type: Date, default: null },
    doneById: { type: String, default: null },
    early: { type: new Schema({ reason: String, byId: String, at: Date }, { _id: false }), default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'inventory_deliveries' },
);
deliverySchema.index({ soId: 1 });
deliverySchema.index({ status: 1, createdAt: 1 });
deliverySchema.index({ status: 1, 'lines.variantId': 1 });

export const DeliveryModel: Model<DeliveryDoc> =
  (mongoose.models['InventoryDelivery'] as Model<DeliveryDoc> | undefined) ??
  mongoose.model<DeliveryDoc>('InventoryDelivery', deliverySchema);
