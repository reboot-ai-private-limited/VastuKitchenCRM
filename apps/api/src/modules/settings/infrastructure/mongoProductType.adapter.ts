import mongoose, { Schema, type Model } from 'mongoose';
import type { ProductTypeDto } from '@vastu/contracts';
import type { ProductTypeRepositoryPort } from '../domain/productType.js';

interface ProductTypeDoc {
  key: string;
  name: string;
  archived: boolean;
}

const schema = new Schema<ProductTypeDoc>(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    archived: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const ProductTypeModel: Model<ProductTypeDoc> =
  (mongoose.models['ProductType'] as Model<ProductTypeDoc>) ??
  mongoose.model<ProductTypeDoc>('ProductType', schema);

export class MongoProductTypeRepository implements ProductTypeRepositoryPort {
  async findAll(): Promise<ProductTypeDto[]> {
    const docs = await ProductTypeModel.find({}).sort({ _id: 1 });
    return docs.map((d) => ({ key: d.key, name: d.name, archived: d.archived }));
  }

  async insertMissing(types: Array<Pick<ProductTypeDto, 'key' | 'name'>>): Promise<void> {
    // One at a time, so the list keeps the order given.
    for (const t of types) {
      await ProductTypeModel.updateOne(
        { key: t.key },
        { $setOnInsert: { key: t.key, name: t.name, archived: false } },
        { upsert: true },
      );
    }
  }

  async update(key: string, patch: { name?: string; archived?: boolean }): Promise<boolean> {
    return (await ProductTypeModel.updateOne({ key }, { $set: patch })).matchedCount === 1;
  }
}
