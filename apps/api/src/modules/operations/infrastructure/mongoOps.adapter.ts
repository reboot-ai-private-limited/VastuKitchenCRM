import type { HydratedDocument } from 'mongoose';
import { OPS_STAGES } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { legacyDoneStage } from '../domain/ops.rules.js';
import { isDuplicateKey } from '@/shared/db/mongoErrors.js';
import type { NewOpsRecord, OpsRecord } from '../domain/ops.entity.js';
import type { OpsRepositoryPort } from '../domain/ports.js';
import { OpsModel, type OpsDoc } from './ops.schema.js';

function toEntity(doc: HydratedDocument<OpsDoc>): OpsRecord {
  const o = doc.toObject();
  // Jobs started before a stage existed get it back as already done, in its place.
  const stored = new Map(o.stages.map((s) => [s.key, s]));
  o.stages = OPS_STAGES.map((key) => stored.get(key) ?? legacyDoneStage(key, o.startedAt));
  return {
    id: doc.id as string,
    projectId: o.projectId,
    stages: o.stages.map(({ payment: _legacy, ...s }) => ({
      ...s,
      items: s.items.map((i) => ({ ...i, files: [...i.files] })),
      forecastChanges: [...s.forecastChanges],
    })),
    requirements: o.requirements.map((q) => ({ ...q, media: [...q.media] })),
    payments: [
      ...(o.payments ?? []),
      // A job paid before the ledger: its single payment becomes the first receipt.
      ...o.stages.flatMap((s) =>
        s.key === 'PAYMENT' && s.payment && !(o.payments ?? []).length
          ? [
              {
                id: `legacy-${doc.id as string}`,
                amount: s.payment.amount,
                mode: s.payment.mode,
                paidOn: s.payment.at.toISOString().slice(0, 10),
                reference: null,
                note: s.payment.note,
                byId: s.payment.byId,
                at: s.payment.at,
              },
            ]
          : [],
      ),
    ],
    startedAt: o.startedAt,
    startedById: o.startedById,
    fromTodos: o.fromTodos ?? false,
  };
}

export class MongoOpsRepository implements OpsRepositoryPort {
  async findByProject(projectId: string): Promise<OpsRecord | null> {
    const doc = await OpsModel.findOne({ projectId });
    return doc ? toEntity(doc) : null;
  }

  async create(record: NewOpsRecord): Promise<OpsRecord> {
    try {
      return toEntity(await OpsModel.create(record));
    } catch (err) {
      if (isDuplicateKey(err)) throw AppError.conflict('This project is already in production.');
      throw err;
    }
  }

  async save(record: OpsRecord): Promise<void> {
    const { id, ...rest } = record;
    await OpsModel.updateOne({ _id: id }, { $set: rest });
  }

  async listAll(): Promise<OpsRecord[]> {
    return (await OpsModel.find().sort({ startedAt: -1 }).limit(1000)).map(toEntity);
  }

  async findWithLateStages(today: string, limit: number): Promise<OpsRecord[]> {
    const docs = await OpsModel.find({
      stages: { $elemMatch: { status: { $ne: 'DONE' }, forecastOn: { $ne: null, $lt: today } } },
    })
      .sort({ startedAt: 1 })
      .limit(limit);
    return docs.map(toEntity);
  }
}
