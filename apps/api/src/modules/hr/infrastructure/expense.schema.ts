import mongoose, { Schema, Types, type Model } from 'mongoose';
import { EXPENSE_CATEGORIES, EXPENSE_PAY_MODES, EXPENSE_STATUSES, type ExpenseStatus } from '@vastu/contracts';
import type { ExpenseClaim, ExpenseRepositoryPort } from '../domain/ports.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

type ExpenseDoc = Omit<ExpenseClaim, 'id' | 'userId'> & { tenantId: string; userId: Types.ObjectId };

const schema = new Schema<ExpenseDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    date: { type: String, required: true },
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    amount: { type: Number, required: true },
    note: { type: String, required: true },
    proofs: [{ _id: false, publicId: String, name: String, format: String, bytes: Number }],
    status: { type: String, enum: EXPENSE_STATUSES, required: true },
    payMode: { type: String, enum: EXPENSE_PAY_MODES, required: true },
    payslip: { type: Schema.Types.Mixed, default: null },
    paid: { type: Schema.Types.Mixed, default: null },
    createdById: { type: String, required: true },
    createdAt: { type: Date, required: true },
    decidedById: { type: String, default: null },
    decisionNote: { type: String, default: null },
  },
  { collection: 'hr_expense_claims' },
);
schema.index({ tenantId: 1, userId: 1, createdAt: -1 });
schema.index({ tenantId: 1, status: 1 });

const ExpenseModel: Model<ExpenseDoc> =
  (mongoose.models['HrExpenseClaim'] as Model<ExpenseDoc>) ?? mongoose.model<ExpenseDoc>('HrExpenseClaim', schema);

const toClaim = (d: ExpenseDoc & { _id: Types.ObjectId }): ExpenseClaim => ({
  id: String(d._id),
  userId: String(d.userId),
  date: d.date,
  category: d.category,
  amount: d.amount,
  note: d.note,
  proofs: d.proofs.map((p) => ({ publicId: p.publicId, name: p.name, format: p.format, bytes: p.bytes })),
  status: d.status,
  payMode: d.payMode,
  payslip: d.payslip ?? null,
  paid: d.paid ?? null,
  createdById: d.createdById,
  createdAt: d.createdAt,
  decidedById: d.decidedById ?? null,
  decisionNote: d.decisionNote ?? null,
});

export class MongoExpenseRepository implements ExpenseRepositoryPort {
  constructor(private readonly tenantId: string = DEFAULT_TENANT) {}

  private users(ids: string[]) {
    return ids.map((u) => new Types.ObjectId(u));
  }

  async find(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await ExpenseModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toClaim(d) : null;
  }

  async list(filter: { userIds?: string[]; statuses?: ExpenseStatus[] }) {
    const rows = await ExpenseModel.find({
      tenantId: this.tenantId,
      ...(filter.userIds ? { userId: { $in: this.users(filter.userIds) } } : {}),
      ...(filter.statuses ? { status: { $in: filter.statuses } } : {}),
    })
      .sort({ createdAt: -1 })
      .lean();
    return rows.map(toClaim);
  }

  async create(claim: Omit<ExpenseClaim, 'id'>) {
    const d = await ExpenseModel.create({ ...claim, tenantId: this.tenantId, userId: new Types.ObjectId(claim.userId) });
    return toClaim(d.toObject() as ExpenseDoc & { _id: Types.ObjectId });
  }

  async change(id: string, from: ExpenseStatus[], patch: Parameters<ExpenseRepositoryPort['change']>[2]) {
    const r = await ExpenseModel.updateOne({ tenantId: this.tenantId, _id: id, status: { $in: from }, paid: null, payslip: null }, { $set: patch });
    return r.matchedCount === 1;
  }

  async waitingForSalary(userId: string) {
    const rows = await ExpenseModel.find({ tenantId: this.tenantId, userId: new Types.ObjectId(userId), status: 'APPROVED', payMode: 'SALARY', paid: null, payslip: null })
      .sort({ date: 1 })
      .lean();
    return rows.map(toClaim);
  }

  async putOnPayslip(ids: string[], payslip: { runId: string; month: string }) {
    await ExpenseModel.updateMany({ tenantId: this.tenantId, _id: { $in: ids }, payslip: null, paid: null }, { $set: { payslip } });
  }

  async takeOffPayslip(runId: string, userIds: string[]) {
    await ExpenseModel.updateMany({ tenantId: this.tenantId, userId: { $in: this.users(userIds) }, 'payslip.runId': runId, paid: null }, { $set: { payslip: null } });
  }

  async paidWithPayslip(runId: string, userIds: string[], paid: { on: string; reference: string | null; byId: string }) {
    await ExpenseModel.updateMany(
      { tenantId: this.tenantId, userId: { $in: this.users(userIds) }, 'payslip.runId': runId, paid: null },
      { $set: { paid: { via: 'PAYSLIP', ...paid } } },
    );
  }
}
