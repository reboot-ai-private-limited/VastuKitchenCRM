import type { SignInRecord, SignInRepositoryPort, SignInSighting } from '../domain/signIn.js';
import { SignInModel } from './signIn.schema.js';

export class MongoSignInRepository implements SignInRepositoryPort {
  async record({ userId, phone, client, method, device, at }: SignInSighting): Promise<void> {
    const { deviceId, ...details } = device ?? { deviceId: null };
    // Only what this request actually told us, so a sparse refresh never blanks a known handset.
    const known = Object.fromEntries(Object.entries(details).filter(([, v]) => v !== null));
    await SignInModel.updateOne(
      { userId, phone, deviceId: deviceId ?? `unknown-${client}` },
      {
        $set: { ...known, client, lastSeenAt: at, ...(method ? { method } : {}) },
        $setOnInsert: { firstSeenAt: at },
        $inc: { signInCount: method ? 1 : 0 },
      },
      { upsert: true },
    );
  }

  async forUsers(userIds: string[]): Promise<SignInRecord[]> {
    const docs = await SignInModel.find({ userId: { $in: userIds } }).lean();
    return docs.map((d) => ({ ...d, id: String(d._id), userId: String(d.userId) }));
  }

  async removeForUser(userId: string): Promise<void> {
    await SignInModel.deleteMany({ userId });
  }
}
