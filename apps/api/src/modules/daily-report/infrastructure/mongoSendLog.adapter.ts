import mongoose, { Schema, type Model } from 'mongoose';
import type { SendLog } from '../domain/ports.js';

const MAX_TRIES = 5;
/** A send still marked as going after this long was cut off by a restart. */
const STALE_MS = 10 * 60_000;

interface SendDoc {
  date: string;
  userId: string;
  variables: string[];
  status: 'SENDING' | 'SENT' | 'FAILED';
  tries: number;
  claimedAt: Date;
  messageId: string | null;
  error: string | null;
}

const schema = new Schema<SendDoc>(
  {
    date: { type: String, required: true },
    userId: { type: String, required: true },
    variables: { type: [String], required: true },
    status: { type: String, enum: ['SENDING', 'SENT', 'FAILED'], required: true },
    tries: { type: Number, required: true },
    claimedAt: { type: Date, required: true },
    messageId: { type: String, default: null },
    error: { type: String, default: null },
  },
  { collection: 'daily_report_sends' },
);
schema.index({ date: 1, userId: 1 }, { unique: true });

const DailyReportSendModel: Model<SendDoc> =
  (mongoose.models['DailyReportSend'] as Model<SendDoc>) ??
  mongoose.model<SendDoc>('DailyReportSend', schema);

const isDuplicate = (err: unknown) => (err as { code?: number }).code === 11000;

export class MongoSendLog implements SendLog {
  async claim(date: string, userId: string, variables: string[], now: Date) {
    // The unique index is what makes the claim safe, so it must exist before the first insert.
    await DailyReportSendModel.init();
    try {
      await DailyReportSendModel.create({
        date,
        userId,
        variables,
        status: 'SENDING',
        tries: 1,
        claimedAt: now,
      });
      return variables;
    } catch (err) {
      if (!isDuplicate(err)) throw err;
    }
    const retry = await DailyReportSendModel.findOneAndUpdate(
      {
        date,
        userId,
        tries: { $lt: MAX_TRIES },
        $or: [
          { status: 'FAILED' },
          { status: 'SENDING', claimedAt: { $lt: new Date(now.getTime() - STALE_MS) } },
        ],
      },
      { $set: { status: 'SENDING', claimedAt: now }, $inc: { tries: 1 } },
      { new: true },
    ).lean();
    return retry ? retry.variables : null;
  }

  async markSent(date: string, userId: string, messageId: string | null) {
    await DailyReportSendModel.updateOne(
      { date, userId },
      { $set: { status: 'SENT', messageId, error: null } },
    );
  }

  async markFailed(date: string, userId: string, error: string) {
    await DailyReportSendModel.updateOne({ date, userId }, { $set: { status: 'FAILED', error } });
  }
}
