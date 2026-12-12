import { Types } from 'mongoose';
import type { Payslip, PayrollRepositoryPort, PayrollRun, PayrollStatus } from '../domain/ports.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';
import { PayrollRunModel, PayslipModel, type PayrollRunDoc, type PayslipDoc } from './payroll.schemas.js';

type WithId<T> = T & { _id: Types.ObjectId };
const oid = (v: string | null) => (v ? new Types.ObjectId(v) : null);
const str = (v: Types.ObjectId | null | undefined) => (v ? v.toString() : null);

const toRun = (d: WithId<PayrollRunDoc>): PayrollRun => ({
  id: d._id.toString(),
  kind: d.kind ?? 'REGULAR',
  subjectUserId: str(d.subjectUserId),
  month: d.month,
  status: d.status,
  revision: d.revision,
  totals: d.totals as PayrollRun['totals'],
  skipped: d.skipped as PayrollRun['skipped'],
  notes: d.notes,
  createdById: str(d.createdById),
  createdAt: d.createdAt,
  finalizedById: str(d.finalizedById),
  finalizedAt: d.finalizedAt,
  paidOn: d.paidOn,
  paymentRef: d.paymentRef,
  history: d.history.map((h) => ({ at: h.at, byId: str(h.byId), action: h.action, note: h.note })),
});

const runFields = (r: Partial<Omit<PayrollRun, 'id'>>) => {
  const out: Record<string, unknown> = { ...r };
  if ('createdById' in r) out.createdById = oid(r.createdById ?? null);
  if ('finalizedById' in r) out.finalizedById = oid(r.finalizedById ?? null);
  if ('subjectUserId' in r) out.subjectUserId = oid(r.subjectUserId ?? null);
  if (r.history) out.history = r.history.map((h) => ({ ...h, byId: oid(h.byId) }));
  return out;
};

const toSlip = (d: WithId<PayslipDoc>): Payslip => ({ ...(d.data as unknown as Omit<Payslip, 'id' | 'runId' | 'userId' | 'month'>), id: d._id.toString(), runId: d.runId.toString(), userId: d.userId.toString(), month: d.month });
/** The payslip without the fields stored as their own columns. */
function slipData(p: Omit<Payslip, 'id' | 'runId'> & { id?: string; runId?: string }): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...p };
  for (const k of ['id', 'runId', 'userId', 'month']) delete rest[k];
  return rest;
}

export class MongoPayrollRepository implements PayrollRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}

  async listRuns() {
    return (await PayrollRunModel.find({ tenantId: this.tenantId }).lean()).map(toRun);
  }
  async findRun(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await PayrollRunModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toRun(d) : null;
  }
  async findRunByMonth(month: string) {
    const d = await PayrollRunModel.findOne({ tenantId: this.tenantId, month, kind: { $ne: 'SETTLEMENT' } }).lean();
    return d ? toRun(d) : null;
  }
  async findSettlement(userId: string) {
    const d = await PayrollRunModel.findOne({ tenantId: this.tenantId, kind: 'SETTLEMENT', subjectUserId: new Types.ObjectId(userId) }).lean();
    return d ? toRun(d) : null;
  }
  async createRun(r: Omit<PayrollRun, 'id'>) {
    return toRun((await PayrollRunModel.create({ ...runFields(r), tenantId: this.tenantId })).toObject());
  }
  async updateRun(id: string, from: PayrollStatus[], patch: Partial<Omit<PayrollRun, 'id' | 'month'>>) {
    const d = await PayrollRunModel.findOneAndUpdate({ tenantId: this.tenantId, _id: id, status: { $in: from } }, { $set: runFields(patch) }, { new: true }).lean();
    return d ? toRun(d) : null;
  }
  async payslips(runId: string) {
    return (await PayslipModel.find({ tenantId: this.tenantId, runId: new Types.ObjectId(runId) }).lean()).map(toSlip);
  }
  async replacePayslips(runId: string, payslips: Array<Omit<Payslip, 'id' | 'runId'>>) {
    const run = new Types.ObjectId(runId);
    await PayslipModel.deleteMany({ tenantId: this.tenantId, runId: run });
    if (payslips.length)
      await PayslipModel.insertMany(payslips.map((p) => ({ tenantId: this.tenantId, runId: run, userId: new Types.ObjectId(p.userId), month: p.month, data: slipData(p) })));
  }
  async replaceDrafts(runId: string, keepUserIds: string[], payslips: Array<Omit<Payslip, 'id' | 'runId'>>) {
    const run = new Types.ObjectId(runId);
    await PayslipModel.deleteMany({ tenantId: this.tenantId, runId: run, userId: { $nin: keepUserIds.map((u) => new Types.ObjectId(u)) } });
    const rows = payslips.filter((p) => !keepUserIds.includes(p.userId));
    if (rows.length) await PayslipModel.insertMany(rows.map((p) => ({ tenantId: this.tenantId, runId: run, userId: new Types.ObjectId(p.userId), month: p.month, data: slipData(p) })));
  }
  async savePayslip(p: Payslip) {
    await PayslipModel.updateOne({ tenantId: this.tenantId, _id: p.id }, { $set: { data: slipData(p) } });
  }
  async payslipsForUser(userId: string) {
    return (await PayslipModel.find({ tenantId: this.tenantId, userId: new Types.ObjectId(userId) }).lean()).map(toSlip);
  }
  async findPayslip(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await PayslipModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toSlip(d) : null;
  }
}
