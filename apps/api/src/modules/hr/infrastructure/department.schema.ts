import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { Department, DepartmentRepositoryPort } from '../domain/ports.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

interface DepartmentDoc {
  tenantId: string;
  name: string;
  active: boolean;
  roles?: string[];
}
const schema = new Schema<DepartmentDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    name: { type: String, required: true, trim: true },
    active: { type: Boolean, default: true },
    roles: { type: [String], default: [] },
  },
  { collection: 'hr_departments' },
);
schema.index({ tenantId: 1, name: 1 });
const DepartmentModel: Model<DepartmentDoc> =
  (mongoose.models['HrDepartment'] as Model<DepartmentDoc>) ?? mongoose.model<DepartmentDoc>('HrDepartment', schema);

const to = (d: DepartmentDoc & { _id: Types.ObjectId }): Department => ({ id: d._id.toString(), name: d.name, active: d.active, roles: (d.roles ?? []) as Department['roles'] });

export class MongoDepartmentRepository implements DepartmentRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async list() {
    return (await DepartmentModel.find({ tenantId: this.tenantId }).sort({ name: 1 }).lean()).map(to);
  }
  async find(id: string) {
    const d = await DepartmentModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? to(d) : null;
  }
  async create(d: Omit<Department, 'id'>) {
    return to((await DepartmentModel.create({ ...d, tenantId: this.tenantId })).toObject());
  }
  async update(id: string, patch: Partial<Omit<Department, 'id'>>) {
    const d = await DepartmentModel.findOneAndUpdate({ tenantId: this.tenantId, _id: id }, { $set: patch }, { new: true }).lean();
    return d ? to(d) : null;
  }
  async remove(id: string) {
    return (await DepartmentModel.deleteOne({ tenantId: this.tenantId, _id: id })).deletedCount > 0;
  }
}
