import mongoose, { Schema, type Model } from 'mongoose';
import type { NewTransfer, Transfer, TransferRepositoryPort } from '../domain/transfer.entity.js';
import { CounterModel } from './purchase.schema.js';

interface TransferDoc {
  number: string;
  fromLocationId: string;
  toLocationId: string;
  note: string | null;
  lines: { productId: string; variantId: string; quantity: number }[];
  byId: string | null;
  at: Date;
}
const transferSchema = new Schema<TransferDoc>(
  {
    number: { type: String, required: true, unique: true },
    fromLocationId: { type: String, required: true },
    toLocationId: { type: String, required: true },
    note: { type: String, default: null },
    lines: {
      type: [new Schema({ productId: String, variantId: String, quantity: Number }, { _id: false })],
      default: [],
    },
    byId: { type: String, default: null },
    at: { type: Date, required: true },
  },
  { collection: 'inventory_transfers', versionKey: false },
);
transferSchema.index({ at: -1 });
const TransferModel: Model<TransferDoc> =
  (mongoose.models['InventoryTransfer'] as Model<TransferDoc> | undefined) ??
  mongoose.model<TransferDoc>('InventoryTransfer', transferSchema);

const to = (d: TransferDoc & { _id: unknown }): Transfer => ({
  id: String(d._id),
  number: d.number,
  fromLocationId: d.fromLocationId,
  toLocationId: d.toLocationId,
  note: d.note,
  lines: d.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity })),
  byId: d.byId,
  at: d.at,
});

export class MongoTransferRepository implements TransferRepositoryPort {
  async nextNumber(prefix: string, year: number): Promise<string> {
    const c = await CounterModel.findOneAndUpdate({ _id: `${prefix}/${year}` }, { $inc: { seq: 1 } }, { upsert: true, new: true });
    return `${prefix}/${year}/${String(c.seq).padStart(4, '0')}`;
  }
  async create(input: NewTransfer): Promise<Transfer> {
    return to(await TransferModel.create(input));
  }
  async list(page: { page: number; pageSize: number }) {
    const [docs, total] = await Promise.all([
      TransferModel.find().sort({ at: -1 }).skip((page.page - 1) * page.pageSize).limit(page.pageSize).lean(),
      TransferModel.countDocuments(),
    ]);
    return { items: docs.map(to), total };
  }
}
