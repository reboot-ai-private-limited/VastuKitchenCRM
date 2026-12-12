import mongoose, { Schema, Types, type Model } from 'mongoose';
import { LOAN_KINDS, LOAN_STATUSES } from '@vastu/contracts';
import type { Loan, LoanRepositoryPort } from '../domain/ports.js';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

/** Loans and salary advances, recovered from payroll. What was recovered lives on the payslips. */
export interface LoanDoc {
  tenantId: string;
  userId: Types.ObjectId;
  kind: (typeof LOAN_KINDS)[number];
  amount: number;
  issuedOn: string;
  monthlyRecovery: number | null;
  startMonth: string;
  skipMonths: string[];
  note: string | null;
  status: (typeof LOAN_STATUSES)[number];
  closedNote: string | null;
  createdById: Types.ObjectId | null;
  createdAt: Date;
}

const schema = new Schema<LoanDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: LOAN_KINDS, required: true },
    amount: { type: Number, required: true },
    issuedOn: { type: String, required: true },
    monthlyRecovery: { type: Number, default: null },
    startMonth: { type: String, required: true },
    skipMonths: { type: [String], default: [] },
    note: { type: String, default: null },
    status: { type: String, enum: LOAN_STATUSES, default: 'ACTIVE' },
    closedNote: { type: String, default: null },
    createdById: { type: Schema.Types.ObjectId, default: null },
    createdAt: { type: Date, required: true },
  },
  { collection: 'hr_loans' },
);
schema.index({ tenantId: 1, userId: 1, status: 1 });

export const LoanModel: Model<LoanDoc> = (mongoose.models['HrLoan'] as Model<LoanDoc>) ?? mongoose.model<LoanDoc>('HrLoan', schema);

const toLoan = (d: LoanDoc & { _id: Types.ObjectId }): Loan => ({
  id: d._id.toString(),
  userId: d.userId.toString(),
  kind: d.kind,
  amount: d.amount,
  issuedOn: d.issuedOn,
  monthlyRecovery: d.monthlyRecovery,
  startMonth: d.startMonth,
  skipMonths: d.skipMonths,
  note: d.note,
  status: d.status,
  closedNote: d.closedNote,
  createdById: d.createdById ? d.createdById.toString() : null,
  createdAt: d.createdAt,
});

export class MongoLoanRepository implements LoanRepositoryPort {
  constructor(private readonly tenantId = DEFAULT_TENANT) {}
  async list(f: { userId?: string | undefined; status?: Loan['status'] | undefined }) {
    const q: Record<string, unknown> = { tenantId: this.tenantId };
    if (f.userId) q.userId = new Types.ObjectId(f.userId);
    if (f.status) q.status = f.status;
    return (await LoanModel.find(q).sort({ createdAt: -1 }).lean()).map(toLoan);
  }
  async find(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await LoanModel.findOne({ tenantId: this.tenantId, _id: id }).lean();
    return d ? toLoan(d) : null;
  }
  async create(l: Omit<Loan, 'id'>) {
    return toLoan((await LoanModel.create({ ...l, tenantId: this.tenantId, userId: new Types.ObjectId(l.userId), createdById: l.createdById ? new Types.ObjectId(l.createdById) : null })).toObject());
  }
  async update(id: string, patch: Partial<Omit<Loan, 'id' | 'userId'>>) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await LoanModel.findOneAndUpdate({ tenantId: this.tenantId, _id: id }, { $set: patch }, { new: true }).lean();
    return d ? toLoan(d) : null;
  }
}
