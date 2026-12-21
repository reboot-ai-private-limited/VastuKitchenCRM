import mongoose, { Schema, type Model } from 'mongoose';
import type { Billing, BillingRepositoryPort } from '../domain/ports.js';

interface BillingDoc extends Billing {
  customerId: string;
  updatedById: string;
  updatedAt: Date;
}

const text = { type: String, default: null };

const schema = new Schema<BillingDoc>({
  customerId: { type: String, required: true, unique: true },
  billingName: text,
  gstin: text,
  address: text,
  state: text,
  pincode: text,
  updatedById: { type: String, required: true },
  updatedAt: { type: Date, required: true },
});

const BillingModel: Model<BillingDoc> =
  (mongoose.models['CustomerBilling'] as Model<BillingDoc>) ??
  mongoose.model<BillingDoc>('CustomerBilling', schema);

export class MongoBillingRepository implements BillingRepositoryPort {
  async find(customerId: string): Promise<(Billing & { updatedAt: Date }) | null> {
    const d = await BillingModel.findOne({ customerId });
    if (!d) return null;
    const { billingName, gstin, address, state, pincode, updatedAt } = d;
    return { billingName, gstin, address, state, pincode, updatedAt };
  }

  async save(customerId: string, billing: Billing, by: string, at: Date): Promise<void> {
    await BillingModel.updateOne(
      { customerId },
      { $set: { ...billing, updatedById: by, updatedAt: at } },
      { upsert: true },
    );
  }
}
