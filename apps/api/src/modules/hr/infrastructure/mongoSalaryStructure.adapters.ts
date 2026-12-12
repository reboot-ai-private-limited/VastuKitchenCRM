import { Types } from 'mongoose';
import type { ComponentCalc, ComponentDef } from '../engine/index.js';
import type {
  SalaryRevision,
  SalaryRevisionRepositoryPort,
  SalaryTemplate,
  SalaryTemplateRepositoryPort,
} from '../domain/ports.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';
import {
  SalaryRevisionModel,
  SalaryTemplateModel,
  type SalaryRevisionDoc,
  type SalaryTemplateDoc,
} from './salaryStructure.schemas.js';

type WithId<T> = T & { _id: Types.ObjectId };
const oidOrNull = (v: string | null) => (v ? new Types.ObjectId(v) : null);

const toTemplate = (d: WithId<SalaryTemplateDoc>): SalaryTemplate => ({
  id: d._id.toString(),
  name: d.name,
  description: d.description,
  components: d.components as ComponentDef[],
  active: d.active,
  personalFor: d.personalFor ?? null,
  updatedById: d.updatedById ? d.updatedById.toString() : null,
  updatedAt: d.updatedAt,
});

export class MongoSalaryTemplateRepository implements SalaryTemplateRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  async list() {
    return (await SalaryTemplateModel.find({ tenantId: this.tenantId }).lean()).map(toTemplate);
  }

  async find(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await SalaryTemplateModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toTemplate(d) : null;
  }

  async findByName(name: string) {
    const d = await SalaryTemplateModel.findOne({ tenantId: this.tenantId, name })
      .collation({ locale: 'en', strength: 2 })
      .lean();
    return d ? toTemplate(d) : null;
  }

  async create(t: Omit<SalaryTemplate, 'id'>) {
    const d = await SalaryTemplateModel.create({ ...t, tenantId: this.tenantId, updatedById: oidOrNull(t.updatedById) });
    return toTemplate(d.toObject());
  }

  async update(id: string, t: Omit<SalaryTemplate, 'id'>) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await SalaryTemplateModel.findOneAndUpdate(
      { tenantId: this.tenantId, _id: id },
      { $set: { ...t, updatedById: oidOrNull(t.updatedById) } },
      { new: true },
    ).lean();
    return d ? toTemplate(d) : null;
  }
}

const toRevision = (d: WithId<SalaryRevisionDoc>): SalaryRevision => ({
  id: d._id.toString(),
  userId: d.userId.toString(),
  effectiveFrom: d.effectiveFrom,
  templateId: d.templateId.toString(),
  templateName: d.templateName,
  ctcAnnual: d.ctcAnnual,
  overrides: d.overrides as Record<string, ComponentCalc>,
  breakdown: d.breakdown as SalaryRevision['breakdown'],
  components: (d.components as ComponentDef[] | null) ?? undefined,
  note: d.note,
  createdById: d.createdById ? d.createdById.toString() : null,
  createdAt: d.createdAt,
});

export class MongoSalaryRevisionRepository implements SalaryRevisionRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  async forUser(userId: string) {
    if (!Types.ObjectId.isValid(userId)) return [];
    return (await SalaryRevisionModel.find({ tenantId: this.tenantId, userId: new Types.ObjectId(userId) }).lean()).map(toRevision);
  }

  async all() {
    return (await SalaryRevisionModel.find({ tenantId: this.tenantId }).lean()).map(toRevision);
  }

  async upsert(r: Omit<SalaryRevision, 'id'>) {
    const d = await SalaryRevisionModel.findOneAndUpdate(
      { tenantId: this.tenantId, userId: new Types.ObjectId(r.userId), effectiveFrom: r.effectiveFrom },
      {
        $set: {
          templateId: new Types.ObjectId(r.templateId),
          templateName: r.templateName,
          ctcAnnual: r.ctcAnnual,
          overrides: r.overrides,
          breakdown: r.breakdown,
          components: r.components ?? null,
          note: r.note,
          createdById: oidOrNull(r.createdById),
          createdAt: r.createdAt,
        },
      },
      { upsert: true, new: true },
    ).lean();
    return toRevision(d!);
  }

  async remove(userId: string, id: string) {
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(userId)) return false;
    const res = await SalaryRevisionModel.deleteOne({ tenantId: this.tenantId, _id: id, userId: new Types.ObjectId(userId) });
    return res.deletedCount > 0;
  }
}
