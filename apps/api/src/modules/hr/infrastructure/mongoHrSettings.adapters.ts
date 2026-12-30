import { Types } from 'mongoose';
import type { HrPolicyType } from '@vastu/contracts';
import { LEGACY_TYPE_NAME, STANDARD_DOC_TYPES } from '../domain/documents.js';
import { EmployeeCodeConfigModel } from './employeeCodeConfig.schema.js';
import type {
  DocType,
  DocTypeRepositoryPort,
  EmployeeCodeConfigRepositoryPort,
  EmployeeDocument,
  EmployeeDocumentRepositoryPort,
  EmployeeProfile,
  EmployeeProfileRepositoryPort,
  HrAuditEntry,
  HrAuditPort,
  HrPolicyRepositoryPort,
  StoredPolicyVersion,
} from '../domain/ports.js';
import {
  DEFAULT_TENANT,
  EmployeeDocumentModel,
  EmployeeProfileModel,
  HrAuditModel,
  HrDocTypeModel,
  HrPolicyModel,
  type EmployeeProfileDoc,
  type HrDocTypeDoc,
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
  alternateMobile: d.alternateMobile ?? null,
  emergencyName: d.emergencyName ?? null,
  emergencyMobile: d.emergencyMobile ?? null,
  email: d.email ?? null,
  presentAddress: d.presentAddress ?? null,
  presentAddressParts: d.presentAddressParts ?? null,
  addressSame: d.addressSame ?? false,
  permanentAddressParts: d.permanentAddressParts ?? null,
  permanentAddress: d.permanentAddress ?? null,
  qualification: d.qualification ?? null,
  course: d.course ?? null,
  passingYear: d.passingYear ?? null,
  skills: d.skills ?? null,
  previousJobs: (d.previousJobs ?? []).map((j) => ({ employer: j.employer, role: j.role ?? '', years: j.years ?? null })),
  previousEmployer: d.previousEmployer ?? null,
  previousRole: d.previousRole ?? null,
  experienceYears: d.experienceYears ?? null,
  reportingManagerId: d.reportingManagerId ?? null,
  departmentId: d.departmentId ?? null,
  pfMember: d.pfMember ?? null,
  overtime: d.overtime?.type === 'CUSTOM' || d.overtime?.type === 'NONE' ? { type: d.overtime.type, ...(typeof d.overtime.ratePerHour === 'number' ? { ratePerHour: d.overtime.ratePerHour } : {}), ...(typeof d.overtime.graceMinutes === 'number' ? { graceMinutes: d.overtime.graceMinutes } : {}), ...(typeof d.overtime.stepMinutes === 'number' ? { stepMinutes: d.overtime.stepMinutes } : {}) } : { type: 'COMPANY' },
  status: d.status,
  resignedOn: d.resignedOn ?? null,
  lastWorkingDay: d.lastWorkingDay ?? null,
  exitReason: d.exitReason ?? null,
  loginDisabledAt: d.loginDisabledAt ?? null,
  sessionsInvalidBefore: d.sessionsInvalidBefore ?? null,
  ...(typeof d.paidWeeklyOffs === 'boolean' && { paidWeeklyOffs: d.paidWeeklyOffs }),
  ...(typeof d.paidHolidays === 'boolean' && { paidHolidays: d.paidHolidays }),
  noticeWaived: d.noticeWaived ?? false,
  updatedById: d.updatedById ? d.updatedById.toString() : null,
  updatedAt: d.updatedAt,
});

export class MongoEmployeeProfileRepository implements EmployeeProfileRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  async directReports(managerId: string) {
    const ids = await EmployeeProfileModel.distinct('userId', {
      tenantId: this.tenantId, reportingManagerId: managerId, status: { $ne: 'EXITED' },
    });
    return ids.map(String);
  }

  async find(userId: string) {
    if (!Types.ObjectId.isValid(userId)) return null;
    const d = await EmployeeProfileModel.findOne({ tenantId: this.tenantId, userId: new Types.ObjectId(userId) }).lean();
    return d ? toProfile(d) : null;
  }

  async all() {
    return (await EmployeeProfileModel.find({ tenantId: this.tenantId }).lean()).map(toProfile);
  }

  async dueNotices(today: string) {
    return (await EmployeeProfileModel.find({
      tenantId: this.tenantId, status: 'NOTICE', lastWorkingDay: { $type: 'string', $ne: '', $lt: today },
    }).select('userId lastWorkingDay').lean()).map((d) => ({
      userId: d.userId.toString(), lastWorkingDay: d.lastWorkingDay!,
    }));
  }

  async markExited(userId: string, lastWorkingDay: string, at: Date, actorId: string | null) {
    const result = await EmployeeProfileModel.updateOne(
      { tenantId: this.tenantId, userId: new Types.ObjectId(userId), status: 'NOTICE', lastWorkingDay },
      { $set: { status: 'EXITED', updatedAt: at, updatedById: oidOrNull(actorId) } },
    );
    return result.modifiedCount === 1;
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

const toDocument = (d: {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  typeId?: Types.ObjectId | null;
  typeName?: string;
  customName?: string | null;
  number?: string | null;
  type?: EmployeeDocument['type'];
  label: string;
  publicId: string;
  format: string;
  bytes: number;
  resourceType?: 'image' | 'raw' | null;
  uploadedById: Types.ObjectId | null;
  uploadedAt: Date;
}): EmployeeDocument => ({
  id: String(d._id),
  userId: String(d.userId),
  typeId: d.typeId ? String(d.typeId) : null,
  typeName: d.typeName || (d.type ? (LEGACY_TYPE_NAME[d.type] ?? d.type) : 'Document'),
  customName: d.customName ?? null,
  number: d.number ?? null,
  type: d.type ?? null,
  label: d.label,
  publicId: d.publicId,
  format: d.format,
  bytes: d.bytes,
  resourceType: d.resourceType ?? null,
  uploadedById: d.uploadedById ? String(d.uploadedById) : null,
  uploadedAt: d.uploadedAt,
});

export class MongoEmployeeDocumentRepository implements EmployeeDocumentRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  private uid = (userId: string) => (Types.ObjectId.isValid(userId) ? new Types.ObjectId(userId) : null);

  async forUser(userId: string) {
    const u = this.uid(userId);
    if (!u) return [];
    return (await EmployeeDocumentModel.find({ tenantId: this.tenantId, userId: u }).sort({ uploadedAt: -1 }).lean()).map(toDocument);
  }

  async count(userId: string) {
    const u = this.uid(userId);
    return u ? EmployeeDocumentModel.countDocuments({ tenantId: this.tenantId, userId: u }) : 0;
  }

  async find(userId: string, id: string) {
    const u = this.uid(userId);
    if (!u || !Types.ObjectId.isValid(id)) return null;
    const d = await EmployeeDocumentModel.findOne({ tenantId: this.tenantId, userId: u, _id: id }).lean();
    return d ? toDocument(d) : null;
  }

  async add(d: Omit<EmployeeDocument, 'id'>) {
    const doc = await EmployeeDocumentModel.findOneAndUpdate(
      { tenantId: this.tenantId, publicId: d.publicId },
      {
        $setOnInsert: {
          tenantId: this.tenantId,
          userId: new Types.ObjectId(d.userId),
          typeId: oidOrNull(d.typeId),
          typeName: d.typeName,
          customName: d.customName,
          number: d.number,
          label: d.label,
          publicId: d.publicId,
          format: d.format,
          bytes: d.bytes,
          resourceType: d.resourceType,
          uploadedById: oidOrNull(d.uploadedById),
          uploadedAt: d.uploadedAt,
        },
      },
      { upsert: true, new: true },
    ).lean();
    return toDocument(doc!);
  }

  async remove(userId: string, id: string) {
    const u = this.uid(userId);
    if (!u || !Types.ObjectId.isValid(id)) return false;
    return (await EmployeeDocumentModel.deleteOne({ tenantId: this.tenantId, userId: u, _id: id })).deletedCount === 1;
  }

  async setNumber(userId: string, ids: string[], number: string | null) {
    const u = this.uid(userId);
    if (!u) return;
    await EmployeeDocumentModel.updateMany({ tenantId: this.tenantId, userId: u, _id: { $in: ids.filter((i) => Types.ObjectId.isValid(i)) } }, { $set: { number } });
  }

  async removeAll(userId: string) {
    const u = this.uid(userId);
    if (!u) return [];
    const rows = await EmployeeDocumentModel.find({ tenantId: this.tenantId, userId: u }).lean();
    await EmployeeDocumentModel.deleteMany({ tenantId: this.tenantId, userId: u });
    return rows.map((r) => r.publicId);
  }
}

export class MongoEmployeeCodeConfigRepository implements EmployeeCodeConfigRepositoryPort {
  async get() {
    const d = await EmployeeCodeConfigModel.findOne({ key: 'config' }).lean();
    return d ? { prefix: d.prefix, width: d.width } : null;
  }

  async save(config: { prefix: string; width: number }) {
    await EmployeeCodeConfigModel.updateOne({ key: 'config' }, { $set: config }, { upsert: true });
  }
}

const toDocType = (d: HrDocTypeDoc & { _id: Types.ObjectId }): DocType => ({
  id: String(d._id),
  name: d.name,
  hasNumber: d.hasNumber,
  numberLabel: d.numberLabel,
  numberPattern: d.numberPattern,
  minImages: d.minImages,
  maxImages: d.maxImages,
  required: d.required,
  active: d.active,
  custom: d.custom,
  order: d.order,
});

export class MongoDocTypeRepository implements DocTypeRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  async list() {
    if ((await HrDocTypeModel.countDocuments({ tenantId: this.tenantId })) === 0) {
      // Two requests opening it at once could both seed; the second finds them and stops.
      await HrDocTypeModel.insertMany(STANDARD_DOC_TYPES.map((t) => ({ ...t, tenantId: this.tenantId })));
    }
    return (await HrDocTypeModel.find({ tenantId: this.tenantId }).sort({ order: 1, name: 1 }).lean()).map(toDocType);
  }

  async find(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await HrDocTypeModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toDocType(d) : null;
  }

  async create(d: Omit<DocType, 'id'>) {
    return toDocType((await HrDocTypeModel.create({ ...d, tenantId: this.tenantId })).toObject());
  }

  async update(id: string, patch: Partial<Omit<DocType, 'id' | 'custom'>>) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await HrDocTypeModel.findOneAndUpdate({ tenantId: this.tenantId, _id: id }, { $set: patch }, { new: true }).lean();
    return d ? toDocType(d) : null;
  }
}
