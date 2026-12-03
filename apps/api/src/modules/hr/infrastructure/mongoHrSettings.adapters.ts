import { Types } from 'mongoose';
import type { HrPolicyType } from '@vastu/contracts';
import type {
  EmployeeProfile,
  EmployeeProfileRepositoryPort,
  HrAuditEntry,
  HrAuditPort,
  HrPolicyRepositoryPort,
  StoredPolicyVersion,
} from '../domain/ports.js';
import {
  DEFAULT_TENANT,
  EmployeeProfileModel,
  HrAuditModel,
  HrPolicyModel,
  type EmployeeProfileDoc,
  type HrPolicyDoc,
} from './hrSettings.schemas.js';

const oidOrNull = (v: string | null) => (v ? new Types.ObjectId(v) : null);

const toVersion = (d: HrPolicyDoc): StoredPolicyVersion => ({
  type: d.type,
  scope: { level: d.scopeLevel, ref: d.scopeLevel === 'ORG' ? null : d.scopeRef },
  effectiveFrom: d.effectiveFrom,
  payload: d.payload,
  note: d.note,
  changedById: d.changedById ? d.changedById.toString() : null,
  changedAt: d.changedAt,
});

export class MongoHrPolicyRepository implements HrPolicyRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  async list(type: HrPolicyType) {
    return (await HrPolicyModel.find({ tenantId: this.tenantId, type }).lean()).map(toVersion);
  }

  async listAll() {
    return (await HrPolicyModel.find({ tenantId: this.tenantId }).lean()).map(toVersion);
  }

  async upsert(v: StoredPolicyVersion) {
    const key = {
      tenantId: this.tenantId,
      type: v.type,
      scopeLevel: v.scope.level,
      scopeRef: v.scope.ref ?? '',
      effectiveFrom: v.effectiveFrom,
    };
    await HrPolicyModel.updateOne(
      key,
      { $set: { payload: v.payload, note: v.note, changedById: oidOrNull(v.changedById), changedAt: v.changedAt } },
      { upsert: true },
    );
  }

  async remove(type: HrPolicyType, scope: StoredPolicyVersion['scope'], effectiveFrom: string) {
    const res = await HrPolicyModel.deleteOne({
      tenantId: this.tenantId,
      type,
      scopeLevel: scope.level,
      scopeRef: scope.ref ?? '',
      effectiveFrom,
    });
    return res.deletedCount > 0;
  }
}

const toProfile = (d: EmployeeProfileDoc): EmployeeProfile => ({
  userId: d.userId.toString(),
  employeeCode: d.employeeCode,
  joiningDate: d.joiningDate,
  probationEndsOn: d.probationEndsOn,
  confirmedOn: d.confirmedOn,
  contractEndsOn: d.contractEndsOn,
  workState: d.workState,
  gender: d.gender,
  dateOfBirth: d.dateOfBirth,
  pan: d.pan,
  uan: d.uan,
  esiNumber: d.esiNumber,
  bankAccountName: d.bankAccountName,
  bankAccountNumber: d.bankAccountNumber,
  bankIfsc: d.bankIfsc,
  status: d.status,
  resignedOn: d.resignedOn ?? null,
  lastWorkingDay: d.lastWorkingDay ?? null,
  exitReason: d.exitReason ?? null,
  noticeWaived: d.noticeWaived ?? false,
  updatedById: d.updatedById ? d.updatedById.toString() : null,
  updatedAt: d.updatedAt,
});

export class MongoEmployeeProfileRepository implements EmployeeProfileRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  async find(userId: string) {
    if (!Types.ObjectId.isValid(userId)) return null;
    const d = await EmployeeProfileModel.findOne({ tenantId: this.tenantId, userId: new Types.ObjectId(userId) }).lean();
    return d ? toProfile(d) : null;
  }

  async all() {
    return (await EmployeeProfileModel.find({ tenantId: this.tenantId }).lean()).map(toProfile);
  }

  async findByCode(employeeCode: string) {
    const d = await EmployeeProfileModel.findOne({ tenantId: this.tenantId, employeeCode }).lean();
    return d ? toProfile(d) : null;
  }

  async remove(userId: string) {
    if (!Types.ObjectId.isValid(userId)) return;
    await EmployeeProfileModel.deleteOne({ tenantId: this.tenantId, userId: new Types.ObjectId(userId) });
  }

  async save(p: EmployeeProfile) {
    const { userId, updatedById, ...rest } = p;
    await EmployeeProfileModel.updateOne(
      { tenantId: this.tenantId, userId: new Types.ObjectId(userId) },
      { $set: { ...rest, updatedById: oidOrNull(updatedById) } },
      { upsert: true },
    );
  }
}

export class MongoHrAudit implements HrAuditPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  async record(e: Omit<HrAuditEntry, 'id'>) {
    await HrAuditModel.create({ ...e, tenantId: this.tenantId, actorId: oidOrNull(e.actorId) });
  }

  async list(filter: { entity?: string | undefined; entityId?: string | undefined; limit: number }) {
    const q: Record<string, unknown> = { tenantId: this.tenantId };
    if (filter.entity) q.entity = filter.entity;
    if (filter.entityId) q.entityId = filter.entityId;
    const rows = await HrAuditModel.find(q).sort({ at: -1 }).limit(filter.limit).lean();
    return rows.map((r) => ({
      id: r._id.toString(),
      at: r.at,
      actorId: r.actorId ? r.actorId.toString() : null,
      entity: r.entity,
      entityId: r.entityId,
      action: r.action,
      before: r.before,
      after: r.after,
      note: r.note,
    }));
  }
}
