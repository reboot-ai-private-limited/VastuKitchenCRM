import mongoose, { Schema, Types, type Model } from 'mongoose';
import { LIFECYCLE_EVENT_TYPES } from '@vastu/contracts';
import type { LifecycleEvent, LifecycleEventRepositoryPort } from '../domain/ports.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

/** A person's employment timeline: confirmed, extended, exit started, left. */
export interface LifecycleEventDoc {
  tenantId: string;
  userId: Types.ObjectId;
  type: (typeof LIFECYCLE_EVENT_TYPES)[number];
  date: string;
  note: string | null;
  byId: Types.ObjectId | null;
  at: Date;
}

const schema = new Schema<LifecycleEventDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: LIFECYCLE_EVENT_TYPES, required: true },
    date: { type: String, required: true },
    note: { type: String, default: null },
    byId: { type: Schema.Types.ObjectId, default: null },
    at: { type: Date, required: true },
  },
  { collection: 'hr_lifecycle_events' },
);
schema.index({ tenantId: 1, userId: 1, at: -1 });

export const LifecycleEventModel: Model<LifecycleEventDoc> =
  (mongoose.models['HrLifecycleEvent'] as Model<LifecycleEventDoc>) ?? mongoose.model<LifecycleEventDoc>('HrLifecycleEvent', schema);

export class MongoLifecycleEventRepository implements LifecycleEventRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async add(e: LifecycleEvent) {
    await LifecycleEventModel.create({ ...e, tenantId: this.tenantId, userId: new Types.ObjectId(e.userId), byId: e.byId ? new Types.ObjectId(e.byId) : null });
  }
  async forUser(userId: string) {
    return (await LifecycleEventModel.find({ tenantId: this.tenantId, userId: new Types.ObjectId(userId) }).lean()).map((d) => ({
      userId: d.userId.toString(),
      type: d.type,
      date: d.date,
      note: d.note,
      byId: d.byId ? d.byId.toString() : null,
      at: d.at,
    }));
  }
}
