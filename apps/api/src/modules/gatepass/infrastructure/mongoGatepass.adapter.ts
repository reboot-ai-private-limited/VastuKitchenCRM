import mongoose, { Schema, isValidObjectId, type HydratedDocument, type Model } from 'mongoose';
import { GATE_PASS_STATUSES, type GatePassStatus } from '@vastu/contracts';
import type {
  GatePass,
  GatePassRepositoryPort,
  NewGatePass,
  ProjectGate,
} from '../domain/gatepass.js';

type Doc = Omit<GatePass, 'id'>;

const itemSchema = new Schema(
  {
    variantId: { type: String, default: null },
    label: { type: String, required: true },
    unit: { type: String, default: null },
    quantity: { type: Number, required: true },
  },
  { _id: false },
);
const shortSchema = new Schema(
  { label: { type: String, required: true }, quantity: { type: Number, required: true } },
  { _id: false },
);

const passSchema = new Schema<Doc>(
  {
    number: { type: String, required: true, unique: true },
    projectId: { type: String, required: true, index: true },
    projectName: { type: String, required: true },
    customerName: { type: String, default: null },
    siteAddress: { type: String, default: null },
    status: { type: String, enum: GATE_PASS_STATUSES, default: 'ISSUED', index: true },
    items: { type: [itemSchema], default: [] },
    carrierName: { type: String, required: true },
    carrierPhone: { type: String, default: null },
    vehicleNo: { type: String, default: null },
    note: { type: String, default: null },
    issuedById: { type: String, required: true },
    issuedAt: { type: Date, required: true },
    goneOutById: { type: String, default: null },
    goneOutAt: { type: Date, default: null },
    cancelledById: { type: String, default: null },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: null },
    notDeducted: { type: [shortSchema], default: [] },
  },
  { collection: 'gate_passes' },
);

const projectSchema = new Schema(
  {
    _id: { type: String },
    notSending: { type: [String], default: [] },
    version: { type: Number, default: 0 },
  },
  { collection: 'gate_pass_projects' },
);
const counterSchema = new Schema(
  { _id: { type: String }, last: { type: Number, default: 0 } },
  { collection: 'gate_pass_counters' },
);

const model = <T>(name: string, schema: Schema): Model<T> =>
  (mongoose.models[name] as Model<T>) ?? mongoose.model<T>(name, schema as Schema<T>);

export const GatePassModel = model<Doc>('GatePass', passSchema);
const ProjectModel = model<{ _id: string; notSending: string[]; version: number }>(
  'GatePassProject',
  projectSchema,
);
const CounterModel = model<{ _id: string; last: number }>('GatePassCounter', counterSchema);

const toPass = (d: HydratedDocument<Doc>): GatePass => ({
  id: d.id as string,
  number: d.number,
  projectId: d.projectId,
  projectName: d.projectName,
  customerName: d.customerName,
  siteAddress: d.siteAddress,
  status: d.status,
  items: d.items.map((i) => ({
    variantId: i.variantId,
    label: i.label,
    unit: i.unit,
    quantity: i.quantity,
  })),
  carrierName: d.carrierName,
  carrierPhone: d.carrierPhone,
  vehicleNo: d.vehicleNo,
  note: d.note,
  issuedById: d.issuedById,
  issuedAt: d.issuedAt,
  goneOutById: d.goneOutById,
  goneOutAt: d.goneOutAt,
  cancelledById: d.cancelledById,
  cancelledAt: d.cancelledAt,
  cancelReason: d.cancelReason,
  notDeducted: d.notDeducted.map((n) => ({ label: n.label, quantity: n.quantity })),
});

const LIMIT = 300;

export class MongoGatePassRepository implements GatePassRepositoryPort {
  async create(pass: NewGatePass): Promise<GatePass> {
    const year = pass.issuedAt.getFullYear();
    const counter = await CounterModel.findByIdAndUpdate(
      `GP-${year}`,
      { $inc: { last: 1 } },
      { upsert: true, new: true },
    ).lean();
    const number = `GP-${year}-${String(counter!.last).padStart(4, '0')}`;
    return toPass(await GatePassModel.create({ ...pass, number }));
  }

  async findById(id: string): Promise<GatePass | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await GatePassModel.findById(id);
    return doc ? toPass(doc) : null;
  }

  async ofProject(projectId: string): Promise<GatePass[]> {
    return (await GatePassModel.find({ projectId }).sort({ issuedAt: -1 })).map(toPass);
  }

  async list(status: GatePassStatus | undefined): Promise<GatePass[]> {
    return (
      await GatePassModel.find(status ? { status } : {})
        .sort({ issuedAt: -1 })
        .limit(LIMIT)
    ).map(toPass);
  }

  async markGoneOut(id: string, byId: string, at: Date): Promise<GatePass | null> {
    const doc = await GatePassModel.findOneAndUpdate(
      { _id: id, status: 'ISSUED' },
      { $set: { status: 'GONE_OUT', goneOutById: byId, goneOutAt: at } },
      { new: true },
    );
    return doc ? toPass(doc) : null;
  }

  async cancel(id: string, byId: string, at: Date, reason: string): Promise<GatePass | null> {
    const doc = await GatePassModel.findOneAndUpdate(
      { _id: id, status: 'ISSUED' },
      { $set: { status: 'CANCELLED', cancelledById: byId, cancelledAt: at, cancelReason: reason } },
      { new: true },
    );
    return doc ? toPass(doc) : null;
  }

  async setNotDeducted(id: string, notDeducted: GatePass['notDeducted']): Promise<void> {
    await GatePassModel.updateOne({ _id: id }, { $set: { notDeducted } });
  }

  async project(projectId: string): Promise<ProjectGate> {
    const doc = await ProjectModel.findById(projectId).lean();
    return { notSending: doc?.notSending ?? [], version: doc?.version ?? 0 };
  }

  async claim(projectId: string, version: number): Promise<boolean> {
    if (version === 0)
      await ProjectModel.updateOne(
        { _id: projectId },
        { $setOnInsert: { version: 0 } },
        { upsert: true },
      );
    return (
      (await ProjectModel.updateOne({ _id: projectId, version }, { $inc: { version: 1 } }))
        .modifiedCount === 1
    );
  }

  async setNotSending(projectId: string, variantId: string, notSending: boolean): Promise<void> {
    await ProjectModel.updateOne(
      { _id: projectId },
      notSending ? { $addToSet: { notSending: variantId } } : { $pull: { notSending: variantId } },
      { upsert: true },
    );
  }
}
