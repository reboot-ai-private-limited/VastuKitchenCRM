import mongoose, { Schema, type Model } from 'mongoose';
import {
  OPS_ITEM_KEYS,
  OPS_MEDIA_KINDS,
  OPS_STAGE_STATUSES,
  OPS_STAGES,
  PAYMENT_MODES,
  REQUIREMENT_STATUSES,
} from '@vastu/contracts';
import type { OpsRecord } from '../domain/ops.entity.js';

/** One document per project; stages and requirements are small embedded arrays. Ids are strings. */
export type OpsDoc = Omit<OpsRecord, 'id' | 'stages'> & {
  /** `payment` is the single payment of jobs from before the ledger; read into `payments`. */
  stages: Array<OpsRecord['stages'][number] & { payment?: LegacyPayment | null }>;
  createdAt: Date;
  updatedAt: Date;
};

interface LegacyPayment {
  amount: number;
  mode: OpsRecord['payments'][number]['mode'];
  note: string | null;
  byId: string;
  at: Date;
}

const media = new Schema(
  {
    kind: { type: String, enum: OPS_MEDIA_KINDS, required: true },
    publicId: { type: String, required: true },
    fileName: { type: String, default: null },
    bytes: { type: Number, default: null },
    durationSec: { type: Number, default: null },
    resourceType: { type: String, enum: ['image', 'video', 'raw', null], default: null },
    format: { type: String, default: null },
    byId: { type: String, default: null },
  },
  { _id: false },
);

const payment = new Schema(
  {
    id: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    mode: { type: String, enum: PAYMENT_MODES, required: true },
    paidOn: { type: String, required: true },
    reference: { type: String, default: null },
    note: { type: String, default: null },
    byId: { type: String, required: true },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const item = new Schema(
  {
    key: { type: String, enum: OPS_ITEM_KEYS, required: true },
    done: { type: Boolean, default: false },
    doneAt: { type: Date, default: null },
    doneById: { type: String, default: null },
    files: { type: [media], default: [] },
  },
  { _id: false },
);

const forecastChange = new Schema(
  {
    from: { type: String, default: null },
    to: { type: String, required: true },
    reason: { type: String, default: null },
    byId: { type: String, required: true },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const stage = new Schema(
  {
    key: { type: String, enum: OPS_STAGES, required: true },
    status: { type: String, enum: OPS_STAGE_STATUSES, required: true },
    ownerId: { type: String, default: null },
    forecastOn: { type: String, default: null },
    forecastChanges: { type: [forecastChange], default: [] },
    startedAt: { type: Date, default: null },
    doneAt: { type: Date, default: null },
    doneById: { type: String, default: null },
    note: { type: String, default: null },
    items: { type: [item], default: [] },
    payment: {
      type: new Schema(
        {
          amount: { type: Number, required: true, min: 0 },
          mode: { type: String, enum: PAYMENT_MODES, required: true },
          note: { type: String, default: null },
          byId: { type: String, required: true },
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { _id: false },
);

const requirement = new Schema(
  {
    id: { type: String, required: true },
    text: { type: String, default: '' },
    media: { type: [media], default: [] },
    status: { type: String, enum: REQUIREMENT_STATUSES, required: true },
    raisedById: { type: String, required: true },
    raisedAt: { type: Date, required: true },
    resolvedById: { type: String, default: null },
    resolvedAt: { type: Date, default: null },
    resolution: { type: String, default: null },
  },
  { _id: false },
);

const chargeFields = {
  todoId: String,
  label: String,
  amount: Number,
  description: String,
  on: String,
  byId: String,
};
const charge = new Schema(chargeFields, { _id: false });
const removedCharge = new Schema(
  { ...chargeFields, removedOn: String, removedById: String },
  { _id: false },
);

const schema = new Schema<OpsDoc>(
  {
    projectId: { type: String, required: true, unique: true },
    stages: { type: [stage], default: [] },
    requirements: { type: [requirement], default: [] },
    payments: { type: [payment], default: [] },
    charges: { type: [charge], default: [] },
    removedCharges: { type: [removedCharge], default: [] },
    startedAt: { type: Date, required: true },
    startedById: { type: String, required: true },
    fromTodos: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'project_ops' },
);
// The overdue sweep: open stages with a forecast.
schema.index({ 'stages.forecastOn': 1, 'stages.status': 1 });

export const OpsModel: Model<OpsDoc> =
  (mongoose.models['ProjectOps'] as Model<OpsDoc>) ?? mongoose.model<OpsDoc>('ProjectOps', schema);
