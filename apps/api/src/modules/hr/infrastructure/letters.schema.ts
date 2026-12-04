import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { LETTER_STATUSES } from '@vastu/contracts';
import type { GeneratedLetter, GeneratedLetterRepositoryPort, LetterTemplate, LetterTemplateRepositoryPort } from '../domain/ports.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

const model = <T>(name: string, schema: Schema<T>): Model<T> => (mongoose.models[name] as Model<T>) ?? mongoose.model<T>(name, schema);

interface TemplateDoc {
  tenantId: string;
  name: string;
  body: string;
  approver: string | null;
  active: boolean;
}
const templateSchema = new Schema<TemplateDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    name: { type: String, required: true, trim: true },
    body: { type: String, required: true },
    approver: { type: String, default: null },
    active: { type: Boolean, default: true },
  },
  { collection: 'hr_letter_templates' },
);
const TemplateModel = model('HrLetterTemplate', templateSchema);
const toTemplate = (d: TemplateDoc & { _id: Types.ObjectId }): LetterTemplate => ({ id: d._id.toString(), name: d.name, body: d.body, approver: d.approver, active: d.active });

export class MongoLetterTemplateRepository implements LetterTemplateRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async list() {
    return (await TemplateModel.find({ tenantId: this.tenantId }).sort({ name: 1 }).lean()).map(toTemplate);
  }
  async find(id: string) {
    const d = await TemplateModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toTemplate(d) : null;
  }
  async create(t: Omit<LetterTemplate, 'id'>) {
    return toTemplate((await TemplateModel.create({ ...t, tenantId: this.tenantId })).toObject());
  }
  async update(id: string, patch: Partial<Omit<LetterTemplate, 'id'>>) {
    const d = await TemplateModel.findOneAndUpdate({ tenantId: this.tenantId, _id: id }, { $set: patch }, { new: true }).lean();
    return d ? toTemplate(d) : null;
  }
}

interface LetterDoc {
  tenantId: string;
  userId: string;
  employeeName: string;
  employeeCode: string | null;
  templateId: string;
  templateName: string;
  effectiveDate: string;
  text: string;
  status: (typeof LETTER_STATUSES)[number];
  createdAt: Date;
  createdByName: string | null;
  issuedAt: Date | null;
}
const letterSchema = new Schema<LetterDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    employeeCode: { type: String, default: null },
    templateId: { type: String, required: true },
    templateName: { type: String, required: true },
    effectiveDate: { type: String, required: true },
    text: { type: String, required: true },
    status: { type: String, enum: LETTER_STATUSES, required: true },
    createdAt: { type: Date, required: true },
    createdByName: { type: String, default: null },
    issuedAt: { type: Date, default: null },
  },
  { collection: 'hr_letters' },
);
letterSchema.index({ tenantId: 1, createdAt: -1 });
const LetterModel = model('HrLetter', letterSchema);
const toLetter = (d: LetterDoc & { _id: Types.ObjectId }): GeneratedLetter => ({
  id: d._id.toString(),
  userId: d.userId,
  employeeName: d.employeeName,
  employeeCode: d.employeeCode,
  templateId: d.templateId,
  templateName: d.templateName,
  effectiveDate: d.effectiveDate,
  text: d.text,
  status: d.status,
  createdAt: d.createdAt,
  createdByName: d.createdByName,
  issuedAt: d.issuedAt,
});

export class MongoGeneratedLetterRepository implements GeneratedLetterRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async list(filter: { userId?: string } = {}) {
    return (await LetterModel.find({ tenantId: this.tenantId, ...(filter.userId ? { userId: filter.userId } : {}) }).sort({ createdAt: -1 }).lean()).map(toLetter);
  }
  async find(id: string) {
    const d = await LetterModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toLetter(d) : null;
  }
  async create(l: Omit<GeneratedLetter, 'id'>) {
    return toLetter((await LetterModel.create({ ...l, tenantId: this.tenantId })).toObject());
  }
  async update(id: string, patch: Partial<Omit<GeneratedLetter, 'id'>>) {
    const d = await LetterModel.findOneAndUpdate({ tenantId: this.tenantId, _id: id }, { $set: patch }, { new: true }).lean();
    return d ? toLetter(d) : null;
  }
  async remove(id: string) {
    await LetterModel.deleteOne({ tenantId: this.tenantId, _id: id });
  }
}
