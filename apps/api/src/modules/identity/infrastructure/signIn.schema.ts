import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { CLIENT_KINDS, SIGN_IN_METHODS } from '@vastu/contracts';

export interface SignInDoc {
  userId: Types.ObjectId;
  phone: string | null;
  deviceId: string;
  client: (typeof CLIENT_KINDS)[number];
  method: (typeof SIGN_IN_METHODS)[number] | null;
  deviceName: string | null;
  platform: string | null;
  osVersion: string | null;
  browser: string | null;
  appVersion: string | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  signInCount: number;
}

const text = { type: String, default: null };

const schema = new Schema<SignInDoc>({
  userId: { type: Schema.Types.ObjectId, required: true },
  phone: text,
  deviceId: { type: String, required: true },
  client: { type: String, enum: CLIENT_KINDS, required: true },
  method: { type: String, enum: [...SIGN_IN_METHODS, null], default: null },
  deviceName: text,
  platform: text,
  osVersion: text,
  browser: text,
  appVersion: text,
  firstSeenAt: { type: Date, required: true },
  lastSeenAt: { type: Date, required: true },
  signInCount: { type: Number, default: 0 },
});
// No TTL: "never signed in" has to stay true however long ago they did.
schema.index({ userId: 1, phone: 1, deviceId: 1 }, { unique: true });

export const SignInModel: Model<SignInDoc> =
  (mongoose.models['SignIn'] as Model<SignInDoc>) ?? mongoose.model<SignInDoc>('SignIn', schema);
