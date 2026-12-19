import mongoose, { Schema, type Model } from 'mongoose';

export interface AuditDoc {
  at: Date;
  actor: { id: string; name: string; role: string } | null;
  action: string;
  entity: string;
  entityId: string | null;
  entityLabel: string | null;
  before: unknown;
  after: unknown;
  requestId: string | null;
}

const schema = new Schema<AuditDoc>(
  {
    at: { type: Date, required: true, default: () => new Date() },
    actor: { type: { id: String, name: String, role: String }, default: null, _id: false },
    action: { type: String, required: true },
    entity: { type: String, required: true },
    entityId: { type: String, default: null },
    entityLabel: { type: String, default: null },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    requestId: { type: String, default: null },
  },
  { collection: 'audit_logs', versionKey: false },
);
schema.index({ at: -1 });
schema.index({ entity: 1, entityId: 1, at: -1 });
schema.index({ 'actor.id': 1, at: -1 });

export const AuditModel: Model<AuditDoc> =
  (mongoose.models['AuditLog'] as Model<AuditDoc> | undefined) ??
  mongoose.model<AuditDoc>('AuditLog', schema);
