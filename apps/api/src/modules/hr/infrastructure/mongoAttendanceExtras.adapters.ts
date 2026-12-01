import { Types } from 'mongoose';
import { AppError } from '@/shared/errors/AppError.js';
import { isDuplicateKey } from '@/shared/db/mongoErrors.js';
import type {
  Holiday,
  HolidayRepositoryPort,
  Regularization,
  RegularizationRepositoryPort,
  RegularizationStatus,
} from '../domain/ports.js';
import { HolidayModel, type HolidayDoc } from './holiday.schema.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';
import { RegularizationModel, type RegularizationDoc } from './regularization.schema.js';

type WithId<T> = T & { _id: Types.ObjectId };

const toHoliday = (d: WithId<HolidayDoc>): Holiday => ({ id: d._id.toString(), date: d.date, name: d.name, states: d.states, optional: d.optional });

export class MongoHolidayRepository implements HolidayRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  async all() {
    return (await HolidayModel.find({ tenantId: this.tenantId }).lean()).map(toHoliday);
  }

  async create(h: Omit<Holiday, 'id'>) {
    try {
      return toHoliday((await HolidayModel.create({ ...h, tenantId: this.tenantId })).toObject());
    } catch (e) {
      if (isDuplicateKey(e)) throw AppError.conflict(`${h.name} is already on ${h.date}.`);
      throw e;
    }
  }

  async update(id: string, h: Omit<Holiday, 'id'>) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await HolidayModel.findOneAndUpdate({ tenantId: this.tenantId, _id: id }, { $set: h }, { new: true }).lean();
    return d ? toHoliday(d) : null;
  }

  async remove(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await HolidayModel.findOneAndDelete({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toHoliday(d) : null;
  }
}

const toReg = (d: WithId<RegularizationDoc>): Regularization => ({
  id: d._id.toString(),
  userId: d.userId.toString(),
  date: d.date,
  inAt: d.inAt,
  outAt: d.outAt,
  reason: d.reason,
  status: d.status,
  before: { inAt: d.before?.inAt ?? null, outAt: d.before?.outAt ?? null },
  decidedById: d.decidedById ? d.decidedById.toString() : null,
  decidedAt: d.decidedAt,
  decisionNote: d.decisionNote,
  createdAt: d.createdAt,
});

export class MongoRegularizationRepository implements RegularizationRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  async create(r: Omit<Regularization, 'id'>) {
    try {
      return toReg((await RegularizationModel.create({ ...r, tenantId: this.tenantId, userId: new Types.ObjectId(r.userId) })).toObject());
    } catch (e) {
      if (isDuplicateKey(e)) throw AppError.conflict('You already asked to correct that day; wait for a decision or cancel it.');
      throw e;
    }
  }

  async find(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await RegularizationModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toReg(d) : null;
  }

  async list(filter: { userIds?: string[] | undefined; status?: RegularizationStatus | undefined }) {
    const q: Record<string, unknown> = { tenantId: this.tenantId };
    if (filter.userIds) q.userId = { $in: filter.userIds.map((u) => new Types.ObjectId(u)) };
    if (filter.status) q.status = filter.status;
    return (await RegularizationModel.find(q).sort({ createdAt: -1 }).limit(500).lean()).map(toReg);
  }

  async decide(id: string, status: Exclude<RegularizationStatus, 'PENDING'>, byId: string, at: Date, note: string | null) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await RegularizationModel.findOneAndUpdate(
      { tenantId: this.tenantId, _id: id, status: 'PENDING' },
      { $set: { status, decidedById: new Types.ObjectId(byId), decidedAt: at, decisionNote: note } },
      { new: true },
    ).lean();
    return d ? toReg(d) : null;
  }
}
