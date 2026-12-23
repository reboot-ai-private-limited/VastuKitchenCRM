import mongoose, { Schema, Types, type Model } from 'mongoose';
import type { PayslipMail, PayslipMailRepositoryPort } from '../domain/ports.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

interface PayslipMailDoc {
  tenantId: string;
  runId: Types.ObjectId;
  userId: Types.ObjectId;
  payslipId: Types.ObjectId;
  status: PayslipMail['status'];
  to: string | null;
  attempts: number;
  error: string | null;
  nextAttemptAt: Date;
  queuedAt: Date;
  lockedAt: Date | null;
  sentAt: Date | null;
}

const schema = new Schema<PayslipMailDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    runId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    payslipId: { type: Schema.Types.ObjectId, required: true },
    status: { type: String, required: true },
    to: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    error: { type: String, default: null },
    nextAttemptAt: { type: Date, required: true },
    queuedAt: { type: Date, required: true },
    lockedAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
  },
  { collection: 'hr_payslip_mails' },
);
schema.index({ tenantId: 1, runId: 1, userId: 1 }, { unique: true });
schema.index({ tenantId: 1, status: 1, nextAttemptAt: 1 });

const PayslipMailModel: Model<PayslipMailDoc> =
  (mongoose.models['HrPayslipMail'] as Model<PayslipMailDoc>) ?? mongoose.model<PayslipMailDoc>('HrPayslipMail', schema);

const toMail = (d: PayslipMailDoc & { _id: Types.ObjectId }): PayslipMail => ({
  id: String(d._id),
  runId: String(d.runId),
  userId: String(d.userId),
  payslipId: String(d.payslipId),
  status: d.status,
  to: d.to ?? null,
  attempts: d.attempts,
  error: d.error ?? null,
  nextAttemptAt: d.nextAttemptAt,
  sentAt: d.sentAt ?? null,
});

export class MongoPayslipMailRepository implements PayslipMailRepositoryPort {
  constructor(private readonly tenantId: string = DEFAULT_TENANT) {}

  async forRun(runId: string) {
    return (await PayslipMailModel.find({ tenantId: this.tenantId, runId: new Types.ObjectId(runId) }).lean()).map(toMail);
  }

  async queue(items: Array<{ runId: string; userId: string; payslipId: string }>, at: Date) {
    for (const i of items) {
      const key = { tenantId: this.tenantId, runId: new Types.ObjectId(i.runId), userId: new Types.ObjectId(i.userId) };
      const set = { payslipId: new Types.ObjectId(i.payslipId), status: 'QUEUED' as const, attempts: 0, error: null, nextAttemptAt: at, queuedAt: at };
      const found = await PayslipMailModel.findOne(key, { status: 1 }).lean();
      // Upsert, so two people pressing Send at once still make one row.
      if (!found) await PayslipMailModel.updateOne(key, { $setOnInsert: set }, { upsert: true });
      else await PayslipMailModel.updateOne({ ...key, status: { $ne: 'SENDING' } }, { $set: set });
    }
  }

  async claim(at: Date) {
    const d = await PayslipMailModel.findOneAndUpdate(
      { tenantId: this.tenantId, status: 'QUEUED', nextAttemptAt: { $lte: at } },
      { $set: { status: 'SENDING', lockedAt: at } },
      { sort: { queuedAt: 1 }, new: true },
    ).lean();
    return d ? toMail(d) : null;
  }

  async save(m: PayslipMail) {
    await PayslipMailModel.updateOne(
      { tenantId: this.tenantId, _id: m.id },
      { $set: { status: m.status, to: m.to, attempts: m.attempts, error: m.error, nextAttemptAt: m.nextAttemptAt, sentAt: m.sentAt } },
    );
  }

  async cancel(runId: string, userIds: string[]) {
    await PayslipMailModel.updateMany(
      { tenantId: this.tenantId, runId: new Types.ObjectId(runId), userId: { $in: userIds.map((u) => new Types.ObjectId(u)) }, status: { $ne: 'SENDING' } },
      { $set: { status: 'CANCELLED', error: null } },
    );
  }

  async requeueStale(before: Date) {
    await PayslipMailModel.updateMany({ tenantId: this.tenantId, status: 'SENDING', lockedAt: { $lt: before } }, { $set: { status: 'QUEUED' } });
  }
}
