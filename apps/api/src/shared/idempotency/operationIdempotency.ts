import mongoose, { Schema, type Model } from 'mongoose';

export interface OperationOptions {
  idempotencyKey?: string | undefined;
}

interface OperationIdempotencyDoc {
  scope: string;
  actorId: string;
  key: string;
  result: unknown;
  createdAt: Date;
}

const schema = new Schema<OperationIdempotencyDoc>(
  {
    scope: { type: String, required: true },
    actorId: { type: String, required: true },
    key: { type: String, required: true },
    result: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'operation_idempotency_keys' },
);
schema.index({ scope: 1, actorId: 1, key: 1 }, { unique: true });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 86_400 });

const OperationIdempotencyModel: Model<OperationIdempotencyDoc> =
  (mongoose.models['OperationIdempotency'] as Model<OperationIdempotencyDoc>) ??
  mongoose.model<OperationIdempotencyDoc>('OperationIdempotency', schema);

// ponytail: process-local map covers disconnected unit tests; Mongo unique index covers real multi-worker runs
const inMemoryKeys = new Map<string, unknown>();

export async function withOperationIdempotency<T>(
  scope: string,
  actorId: string,
  idempotencyKey: string | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  const cleanKey = idempotencyKey?.trim();
  if (!cleanKey) return fn();

  const composite = `${scope}:${actorId}:${cleanKey}`;
  if (mongoose.connection.readyState === 1) {
    const existing = await OperationIdempotencyModel.findOne({
      scope,
      actorId,
      key: cleanKey,
    }).lean();
    if (existing) {
      return existing.result as T;
    }

    const result = await fn();
    try {
      await OperationIdempotencyModel.create({
        scope,
        actorId,
        key: cleanKey,
        result,
      });
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) {
        const raced = await OperationIdempotencyModel.findOne({
          scope,
          actorId,
          key: cleanKey,
        }).lean();
        if (raced) return raced.result as T;
      }
    }
    return result;
  }

  if (inMemoryKeys.has(composite)) {
    return structuredClone(inMemoryKeys.get(composite)) as T;
  }
  const result = await fn();
  inMemoryKeys.set(composite, structuredClone(result));
  return result;
}
