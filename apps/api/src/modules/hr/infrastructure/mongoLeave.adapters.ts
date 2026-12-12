import { Types } from 'mongoose';
import { isDuplicateKey } from '@/shared/db/mongoErrors.js';
import type {
  LeaveLedgerRepositoryPort,
  LeaveRequest,
  LeaveRequestRepositoryPort,
  LeaveRequestStatus,
  LeaveType,
  LeaveTypeRepositoryPort,
  StoredLeaveEntry,
} from '../domain/ports.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';
import { LeaveEntryModel, LeaveRequestModel, LeaveTypeModel, type LeaveEntryDoc, type LeaveRequestDoc, type LeaveTypeDoc } from './leave.schemas.js';

type WithId<T> = T & { _id: Types.ObjectId };

const toType = ({ _id, tenantId: _t, ...d }: WithId<LeaveTypeDoc>): LeaveType => ({ ...d, id: _id.toString() });

export class MongoLeaveTypeRepository implements LeaveTypeRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async all() {
    return (await LeaveTypeModel.find({ tenantId: this.tenantId }).lean()).map(toType);
  }
  async create(t: Omit<LeaveType, 'id'>) {
    return toType((await LeaveTypeModel.create({ ...t, tenantId: this.tenantId })).toObject());
  }
  async update(id: string, t: Omit<LeaveType, 'id'>) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await LeaveTypeModel.findOneAndUpdate({ tenantId: this.tenantId, _id: id }, { $set: t }, { new: true }).lean();
    return d ? toType(d) : null;
  }
}

const toEntry = (d: WithId<LeaveEntryDoc>): StoredLeaveEntry => ({
  userId: d.userId.toString(),
  typeCode: d.typeCode,
  date: d.date,
  kind: d.kind,
  days: d.days,
  key: d.key,
  note: d.note,
  byId: d.byId ? d.byId.toString() : null,
  at: d.at,
});

export class MongoLeaveLedgerRepository implements LeaveLedgerRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async forUser(userId: string) {
    return (await LeaveEntryModel.find({ tenantId: this.tenantId, userId: new Types.ObjectId(userId) }).lean()).map(toEntry);
  }
  async forUsers(userIds: string[]) {
    return (await LeaveEntryModel.find({ tenantId: this.tenantId, userId: { $in: userIds.map((u) => new Types.ObjectId(u)) } }).lean()).map(toEntry);
  }
  async add(entries: StoredLeaveEntry[]) {
    // One by one: a duplicate key means another read already wrote that credit — skip it.
    for (const e of entries) {
      try {
        await LeaveEntryModel.create({ ...e, tenantId: this.tenantId, userId: new Types.ObjectId(e.userId), byId: e.byId ? new Types.ObjectId(e.byId) : null });
      } catch (err) {
        if (!isDuplicateKey(err)) throw err;
      }
    }
  }
}

const toRequest = (d: WithId<LeaveRequestDoc>): LeaveRequest => ({
  id: d._id.toString(),
  userId: d.userId.toString(),
  typeCode: d.typeCode,
  from: d.from,
  to: d.to,
  halfDay: d.halfDay,
  dates: d.dates,
  days: d.days,
  reason: d.reason,
  ...(d.unpaid ? { unpaid: true } : {}),
  ...(d.byHr ? { byHr: true } : {}),
  status: d.status,
  decidedById: d.decidedById ? d.decidedById.toString() : null,
  decidedAt: d.decidedAt,
  decisionNote: d.decisionNote,
  createdAt: d.createdAt,
});

export class MongoLeaveRequestRepository implements LeaveRequestRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async create(r: Omit<LeaveRequest, 'id'>) {
    return toRequest((await LeaveRequestModel.create({ ...r, tenantId: this.tenantId, userId: new Types.ObjectId(r.userId) })).toObject());
  }
  async find(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await LeaveRequestModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toRequest(d) : null;
  }
  async list(f: { userIds?: string[] | undefined; statuses?: LeaveRequestStatus[] | undefined; overlaps?: { from: string; to: string } | undefined }) {
    const q: Record<string, unknown> = { tenantId: this.tenantId };
    if (f.userIds) q.userId = { $in: f.userIds.map((u) => new Types.ObjectId(u)) };
    if (f.statuses) q.status = { $in: f.statuses };
    if (f.overlaps) {
      q.from = { $lte: f.overlaps.to };
      q.to = { $gte: f.overlaps.from };
    }
    return (await LeaveRequestModel.find(q).sort({ createdAt: -1 }).limit(1000).lean()).map(toRequest);
  }
  async setStatus(id: string, from: LeaveRequestStatus[], to: LeaveRequestStatus, byId: string, at: Date, note: string | null) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await LeaveRequestModel.findOneAndUpdate(
      { tenantId: this.tenantId, _id: id, status: { $in: from } },
      { $set: { status: to, decidedById: new Types.ObjectId(byId), decidedAt: at, decisionNote: note } },
      { new: true },
    ).lean();
    return d ? toRequest(d) : null;
  }
}
