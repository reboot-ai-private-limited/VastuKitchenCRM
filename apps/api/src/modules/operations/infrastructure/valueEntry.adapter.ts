import { Schema, Types, isValidObjectId, model } from 'mongoose';
import type { ValueEntry, ValueEntryRepositoryPort } from '../domain/valueEntry.port.js';

interface ValueEntryDoc {
  projectId: Types.ObjectId;
  amount: number;
  on: string;
  note: string | null;
  byId: string;
  at: Date;
}

const ValueEntryModel = model<ValueEntryDoc>(
  'ProjectValueEntry',
  new Schema<ValueEntryDoc>({
    projectId: { type: Schema.Types.ObjectId, required: true, index: true },
    amount: { type: Number, required: true },
    on: { type: String, required: true },
    note: { type: String, default: null },
    byId: { type: String, required: true },
    at: { type: Date, required: true },
  }),
);

export class MongoValueEntryRepository implements ValueEntryRepositoryPort {
  async add(entry: Omit<ValueEntry, 'id'>): Promise<void> {
    await ValueEntryModel.create(entry);
  }

  async list(projectId: string): Promise<ValueEntry[]> {
    if (!isValidObjectId(projectId)) return [];
    const docs = await ValueEntryModel.find({ projectId }).sort({ on: 1, at: 1 });
    return docs.map((d) => ({
      id: d.id as string,
      projectId,
      amount: d.amount,
      on: d.on,
      note: d.note,
      byId: d.byId,
      at: d.at,
    }));
  }
}
