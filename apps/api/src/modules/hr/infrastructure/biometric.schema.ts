import mongoose, { Schema, Types, type Model } from 'mongoose';
import type {
  BiometricDevice,
  BiometricDeviceRepositoryPort,
  EmployeeBiometric,
  EmployeeBiometricRepositoryPort,
  PunchPush,
  PunchPushRepositoryPort,
  PunchSyncLog,
  RemovedDayRepositoryPort,
  DayAdjustmentRepositoryPort,
  DayAdjustment,
  OvertimeDecision,
  OvertimeDecisionRepositoryPort,
  PunchSyncLogRepositoryPort,
  WorkLocation,
  WorkLocationRepositoryPort,
} from '../domain/ports.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

const model = <T>(name: string, schema: Schema<T>): Model<T> =>
  (mongoose.models[name] as Model<T>) ?? mongoose.model<T>(name, schema);
const oid = (v: string | null) => (v ? new Types.ObjectId(v) : null);
const idOf = (v: Types.ObjectId | null) => (v ? v.toString() : null);

// ---- work locations ----

interface LocationDoc {
  tenantId: string;
  name: string;
  state: string | null;
  address: string | null;
  active: boolean;
}
const locationSchema = new Schema<LocationDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    name: { type: String, required: true, trim: true },
    state: { type: String, default: null },
    address: { type: String, default: null },
    active: { type: Boolean, default: true },
  },
  { collection: 'hr_work_locations' },
);
locationSchema.index({ tenantId: 1, name: 1 });
const LocationModel = model('HrWorkLocation', locationSchema);

const toLocation = (d: LocationDoc & { _id: Types.ObjectId }): WorkLocation => ({
  id: d._id.toString(),
  name: d.name,
  state: d.state,
  address: d.address,
  active: d.active,
});

export class MongoWorkLocationRepository implements WorkLocationRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async list() {
    return (await LocationModel.find({ tenantId: this.tenantId }).sort({ name: 1 }).lean()).map(toLocation);
  }
  async find(id: string) {
    const d = await LocationModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toLocation(d) : null;
  }
  async create(l: Omit<WorkLocation, 'id'>) {
    return toLocation((await LocationModel.create({ ...l, tenantId: this.tenantId })).toObject());
  }
  async update(id: string, patch: Partial<Omit<WorkLocation, 'id'>>) {
    const d = await LocationModel.findOneAndUpdate({ tenantId: this.tenantId, _id: id }, { $set: patch }, { new: true }).lean();
    return d ? toLocation(d) : null;
  }
  async remove(id: string) {
    return (await LocationModel.deleteOne({ tenantId: this.tenantId, _id: id })).deletedCount > 0;
  }
}

// ---- biometric machines ----

interface DeviceDoc {
  tenantId: string;
  provider: string;
  serial: string;
  name: string | null;
  model: string | null;
  locationId: Types.ObjectId | null;
  lastActive: Date | null;
  enrolledCount: number | null;
  syncedAt: Date | null;
}
const deviceSchema = new Schema<DeviceDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    provider: { type: String, required: true },
    serial: { type: String, required: true },
    name: { type: String, default: null },
    model: { type: String, default: null },
    locationId: { type: Schema.Types.ObjectId, default: null },
    lastActive: { type: Date, default: null },
    enrolledCount: { type: Number, default: null },
    syncedAt: { type: Date, default: null },
  },
  { collection: 'hr_biometric_devices' },
);
deviceSchema.index({ tenantId: 1, provider: 1, serial: 1 }, { unique: true, name: 'device_per_provider_serial' });
const DeviceModel = model('HrBiometricDevice', deviceSchema);

const toDevice = (d: DeviceDoc & { _id: Types.ObjectId }): BiometricDevice => ({
  id: d._id.toString(),
  provider: d.provider,
  serial: d.serial,
  name: d.name,
  model: d.model,
  locationId: idOf(d.locationId),
  lastActive: d.lastActive,
  enrolledCount: d.enrolledCount,
  syncedAt: d.syncedAt,
});

export class MongoBiometricDeviceRepository implements BiometricDeviceRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async list() {
    return (await DeviceModel.find({ tenantId: this.tenantId }).sort({ serial: 1 }).lean()).map(toDevice);
  }
  async find(id: string) {
    const d = await DeviceModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toDevice(d) : null;
  }
  async findBySerial(provider: string, serial: string) {
    const d = await DeviceModel.findOne({ tenantId: this.tenantId, provider, serial }).lean();
    return d ? toDevice(d) : null;
  }
  async create(d: Omit<BiometricDevice, 'id'>) {
    return toDevice((await DeviceModel.create({ ...d, locationId: oid(d.locationId), tenantId: this.tenantId })).toObject());
  }
  async update(id: string, patch: Partial<Omit<BiometricDevice, 'id' | 'provider' | 'serial'>>) {
    const { locationId, ...rest } = patch;
    const set: Record<string, unknown> = { ...rest };
    if (locationId !== undefined) set['locationId'] = oid(locationId);
    const d = await DeviceModel.findOneAndUpdate({ tenantId: this.tenantId, _id: id }, { $set: set }, { new: true }).lean();
    return d ? toDevice(d) : null;
  }
}

// ---- a person's location and machine ID ----

interface EmployeeBiometricDoc {
  tenantId: string;
  userId: Types.ObjectId;
  locationId: Types.ObjectId | null;
  providerStaffId: string | null;
  biometricId: string | null;
  deviceId: Types.ObjectId | null;
  enrolledAt: Date | null;
}
const employeeSchema = new Schema<EmployeeBiometricDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    locationId: { type: Schema.Types.ObjectId, default: null },
    providerStaffId: { type: String, default: null },
    biometricId: { type: String, default: null },
    deviceId: { type: Schema.Types.ObjectId, default: null },
    enrolledAt: { type: Date, default: null },
  },
  { collection: 'hr_employee_biometric' },
);
employeeSchema.index({ tenantId: 1, userId: 1 }, { unique: true, name: 'one_per_person' });
const EmployeeBiometricModel = model('HrEmployeeBiometric', employeeSchema);

const toEmployee = (d: EmployeeBiometricDoc): EmployeeBiometric => ({
  userId: d.userId.toString(),
  locationId: idOf(d.locationId),
  providerStaffId: d.providerStaffId,
  biometricId: d.biometricId,
  deviceId: idOf(d.deviceId),
  enrolledAt: d.enrolledAt,
});

export class MongoEmployeeBiometricRepository implements EmployeeBiometricRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async find(userId: string) {
    const d = await EmployeeBiometricModel.findOne({ tenantId: this.tenantId, userId }).lean();
    return d ? toEmployee(d) : null;
  }
  async all() {
    return (await EmployeeBiometricModel.find({ tenantId: this.tenantId }).lean()).map(toEmployee);
  }
  async save(b: EmployeeBiometric) {
    await EmployeeBiometricModel.updateOne(
      { tenantId: this.tenantId, userId: b.userId },
      {
        $set: {
          locationId: oid(b.locationId),
          providerStaffId: b.providerStaffId,
          biometricId: b.biometricId,
          deviceId: oid(b.deviceId),
          enrolledAt: b.enrolledAt,
        },
      },
      { upsert: true },
    );
  }
}

// ---- the last punch import ----

interface PunchSyncDoc extends PunchSyncLog {
  tenantId: string;
}
const punchSyncSchema = new Schema<PunchSyncDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    at: { type: Date, required: true },
    from: String,
    to: String,
    imported: Number,
    skippedCorrected: Number,
    skippedLocked: Number,
    unmapped: { type: [{ providerStaffId: String, name: { type: String, default: null }, punches: Number, _id: false }], default: [] },
  },
  { collection: 'hr_punch_syncs' },
);
punchSyncSchema.index({ tenantId: 1, at: -1 });
const PunchSyncModel = model('HrPunchSync', punchSyncSchema);

export class MongoPunchSyncLogRepository implements PunchSyncLogRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async latest() {
    const d = await PunchSyncModel.findOne({ tenantId: this.tenantId }).sort({ at: -1 }).lean();
    if (!d) return null;
    return { at: d.at, from: d.from, to: d.to, imported: d.imported, skippedCorrected: d.skippedCorrected, skippedLocked: d.skippedLocked, unmapped: d.unmapped };
  }
  async save(l: PunchSyncLog) {
    await PunchSyncModel.create({ ...l, tenantId: this.tenantId });
  }
}

// ---- HR changes sent back to the service ----

interface PunchPushDoc {
  tenantId: string;
  userId: Types.ObjectId;
  date: string;
  status: PunchPush['status'];
  reason: string | null;
  at: Date;
}
const pushSchema = new Schema<PunchPushDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    date: { type: String, required: true },
    status: { type: String, required: true, enum: ['SENT', 'FAILED', 'NOT_SENT'] },
    reason: { type: String, default: null },
    at: { type: Date, required: true },
  },
  { collection: 'hr_punch_pushes' },
);
pushSchema.index({ tenantId: 1, userId: 1, date: 1 }, { unique: true, name: 'one_per_person_day' });
pushSchema.index({ tenantId: 1, at: -1 });
const PunchPushModel = model('HrPunchPush', pushSchema);

export class MongoPunchPushRepository implements PunchPushRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async save(p: PunchPush) {
    await PunchPushModel.updateOne(
      { tenantId: this.tenantId, userId: p.userId, date: p.date },
      { $set: { status: p.status, reason: p.reason, at: p.at } },
      { upsert: true },
    );
  }
  async recent(limit: number) {
    const rows = await PunchPushModel.find({ tenantId: this.tenantId }).sort({ at: -1 }).limit(limit).lean();
    return rows.map((d) => ({ userId: d.userId.toString(), date: d.date, status: d.status, reason: d.reason, at: d.at }));
  }
}

// ---- days HR removed ----

const removedSchema = new Schema<{ tenantId: string; userId: Types.ObjectId; date: string }>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    date: { type: String, required: true },
  },
  { collection: 'hr_removed_days' },
);
removedSchema.index({ tenantId: 1, userId: 1, date: 1 }, { unique: true, name: 'one_per_person_day' });
const RemovedDayModel = model('HrRemovedDay', removedSchema);

export class MongoRemovedDayRepository implements RemovedDayRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async add(userId: string, date: string) {
    const key = { tenantId: this.tenantId, userId, date };
    await RemovedDayModel.updateOne(key, { $setOnInsert: key }, { upsert: true });
  }
  async clear(userId: string, date: string) {
    await RemovedDayModel.deleteOne({ tenantId: this.tenantId, userId, date });
  }
  async has(userId: string, date: string) {
    return (await RemovedDayModel.exists({ tenantId: this.tenantId, userId, date })) !== null;
  }
}

// ---- HR's edits of a person's day ----

interface AdjustmentDoc {
  tenantId: string;
  userId: Types.ObjectId;
  date: string;
  status?: string;
  inTime?: string | null;
  outTime?: string | null;
  overtimeMinutes?: number;
  unpaid?: boolean;
  note: string | null;
  byId: string | null;
  at: Date;
}
const adjustmentSchema = new Schema<AdjustmentDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    date: { type: String, required: true },
    status: { type: String },
    inTime: { type: String, default: undefined },
    outTime: { type: String, default: undefined },
    overtimeMinutes: { type: Number },
    unpaid: { type: Boolean },
    note: { type: String, default: null },
    byId: { type: String, default: null },
    at: { type: Date, required: true },
  },
  { collection: 'hr_day_adjustments' },
);
adjustmentSchema.index({ tenantId: 1, userId: 1, date: 1 }, { unique: true, name: 'one_per_person_day' });
adjustmentSchema.index({ tenantId: 1, date: 1 });
const AdjustmentModel = model('HrDayAdjustment', adjustmentSchema);

const toAdjustment = (d: AdjustmentDoc): DayAdjustment => ({
  userId: d.userId.toString(),
  date: d.date,
  ...(d.status !== undefined && d.status !== null ? { status: d.status as DayAdjustment['status'] } : {}),
  ...(d.inTime !== undefined ? { inTime: d.inTime } : {}),
  ...(d.outTime !== undefined ? { outTime: d.outTime } : {}),
  ...(d.overtimeMinutes !== undefined && d.overtimeMinutes !== null ? { overtimeMinutes: d.overtimeMinutes } : {}),
  ...(d.unpaid !== undefined && d.unpaid !== null ? { unpaid: d.unpaid } : {}),
  note: d.note ?? null,
  byId: d.byId ?? null,
  at: d.at,
});

export class MongoDayAdjustmentRepository implements DayAdjustmentRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  private async list(filter: Record<string, unknown>) {
    const rows = await AdjustmentModel.find({ tenantId: this.tenantId, ...filter }).sort({ date: 1 }).lean();
    return rows.map((r) => toAdjustment(r as unknown as AdjustmentDoc));
  }
  forMonth(month: string) {
    return this.list({ date: { $gte: `${month}-01`, $lte: `${month}-31` } });
  }
  forUserMonth(userId: string, month: string) {
    return this.list({ userId, date: { $gte: `${month}-01`, $lte: `${month}-31` } });
  }
  forRange(from: string, to: string) {
    return this.list({ date: { $gte: from, $lte: to } });
  }
  async find(userId: string, date: string) {
    const r = await AdjustmentModel.findOne({ tenantId: this.tenantId, userId, date }).lean();
    return r ? toAdjustment(r as unknown as AdjustmentDoc) : null;
  }
  async save(a: DayAdjustment) {
    const { userId, date, ...rest } = a;
    const set: Record<string, unknown> = { note: rest.note, byId: rest.byId, at: rest.at };
    const unset: Record<string, 1> = {};
    for (const k of ['status', 'inTime', 'outTime', 'overtimeMinutes', 'unpaid'] as const) {
      if (rest[k] === undefined) unset[k] = 1;
      else set[k] = rest[k];
    }
    await AdjustmentModel.updateOne({ tenantId: this.tenantId, userId, date }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { upsert: true });
  }
  async remove(userId: string, date: string) {
    return (await AdjustmentModel.deleteOne({ tenantId: this.tenantId, userId, date })).deletedCount > 0;
  }
}

// ---- HR's overtime choice for a person and month ----

interface DecisionDoc {
  tenantId: string;
  userId: Types.ObjectId;
  month: string;
  carryMinutes: number;
  payDueMinutes: number;
  byId: string | null;
  at: Date;
}
const decisionSchema = new Schema<DecisionDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    month: { type: String, required: true },
    carryMinutes: { type: Number, required: true, default: 0 },
    payDueMinutes: { type: Number, required: true, default: 0 },
    byId: { type: String, default: null },
    at: { type: Date, required: true },
  },
  { collection: 'hr_overtime_decisions' },
);
decisionSchema.index({ tenantId: 1, userId: 1, month: 1 }, { unique: true, name: 'one_per_person_month' });
const DecisionModel = model('HrOvertimeDecision', decisionSchema);
const toDecision = (d: DecisionDoc): OvertimeDecision => ({ userId: d.userId.toString(), month: d.month, carryMinutes: d.carryMinutes, payDueMinutes: d.payDueMinutes, byId: d.byId ?? null, at: d.at });

export class MongoOvertimeDecisionRepository implements OvertimeDecisionRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async forMonth(month: string) {
    return (await DecisionModel.find({ tenantId: this.tenantId, month }).lean()).map((r) => toDecision(r as unknown as DecisionDoc));
  }
  async find(userId: string, month: string) {
    const r = await DecisionModel.findOne({ tenantId: this.tenantId, userId, month }).lean();
    return r ? toDecision(r as unknown as DecisionDoc) : null;
  }
  async save(d: OvertimeDecision) {
    const { userId, month, ...rest } = d;
    await DecisionModel.updateOne({ tenantId: this.tenantId, userId, month }, { $set: rest }, { upsert: true });
  }
}
