import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { PAYROLL_STATUSES } from '@vastu/contracts';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

/** Payroll runs and their payslips (ADR-0013, Phase 4). Payslips are snapshots: stored whole. */

export interface PayrollRunDoc {
  tenantId: string;
  kind: 'REGULAR' | 'SETTLEMENT';
  subjectUserId: Types.ObjectId | null;
  month: string;
  status: (typeof PAYROLL_STATUSES)[number];
  revision: number;
  totals: unknown;
  skipped: unknown[];
  notes: string[];
  createdById: Types.ObjectId | null;
  createdAt: Date;
  finalizedById: Types.ObjectId | null;
  finalizedAt: Date | null;
  paidOn: string | null;
  paymentRef: string | null;
  history: Array<{ at: Date; byId: Types.ObjectId | null; action: string; note: string | null }>;
}

const runSchema = new Schema<PayrollRunDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    kind: { type: String, enum: ['REGULAR', 'SETTLEMENT'], default: 'REGULAR' },
    subjectUserId: { type: Schema.Types.ObjectId, default: null },
    month: { type: String, required: true },
    status: { type: String, enum: PAYROLL_STATUSES, required: true },
    revision: { type: Number, default: 1 },
    totals: { type: Schema.Types.Mixed, required: true },
    skipped: { type: [Schema.Types.Mixed], default: [] },
    notes: { type: [String], default: [] },
    createdById: { type: Schema.Types.ObjectId, default: null },
    createdAt: { type: Date, required: true },
    finalizedById: { type: Schema.Types.ObjectId, default: null },
    finalizedAt: { type: Date, default: null },
    paidOn: { type: String, default: null },
    paymentRef: { type: String, default: null },
    history: [{ _id: false, at: Date, byId: { type: Schema.Types.ObjectId, default: null }, action: String, note: { type: String, default: null } }],
  },
  { collection: 'hr_payroll_runs', minimize: false },
);
// One regular run a month; one settlement per person.
runSchema.index({ tenantId: 1, month: 1 }, { name: 'regular_run_per_month', unique: true, partialFilterExpression: { kind: 'REGULAR' } });
runSchema.index({ tenantId: 1, subjectUserId: 1 }, { name: 'settlement_per_person', unique: true, partialFilterExpression: { kind: 'SETTLEMENT' } });
export const PayrollRunModel: Model<PayrollRunDoc> =
  (mongoose.models['HrPayrollRun'] as Model<PayrollRunDoc>) ?? mongoose.model<PayrollRunDoc>('HrPayrollRun', runSchema);

export interface PayslipDoc {
  tenantId: string;
  runId: Types.ObjectId;
  userId: Types.ObjectId;
  month: string;
  /** Everything else of the payslip, as computed. */
  data: Record<string, unknown>;
}

const payslipSchema = new Schema<PayslipDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    runId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    month: { type: String, required: true },
    data: { type: Schema.Types.Mixed, required: true },
  },
  { collection: 'hr_payslips', minimize: false },
);
payslipSchema.index({ tenantId: 1, runId: 1, userId: 1 }, { unique: true });
payslipSchema.index({ tenantId: 1, userId: 1, month: -1 });
export const PayslipModel: Model<PayslipDoc> =
  (mongoose.models['HrPayslip'] as Model<PayslipDoc>) ?? mongoose.model<PayslipDoc>('HrPayslip', payslipSchema);
