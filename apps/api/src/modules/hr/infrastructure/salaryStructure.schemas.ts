import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

/** Salary templates and each person's dated salary revisions (ADR-0013). */

export interface SalaryTemplateDoc {
  tenantId: string;
  name: string;
  description: string | null;
  /** Engine ComponentDef[], validated by the use case before it gets here. */
  components: unknown[];
  active: boolean;
  personalFor?: string | null;
  updatedById: Types.ObjectId | null;
  updatedAt: Date;
}

const salaryTemplateSchema = new Schema<SalaryTemplateDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    components: { type: [Schema.Types.Mixed], required: true },
    active: { type: Boolean, default: true },
    personalFor: { type: String, default: null },
    updatedById: { type: Schema.Types.ObjectId, default: null },
    updatedAt: { type: Date, required: true },
  },
  { collection: 'hr_salary_templates', minimize: false },
);
salaryTemplateSchema.index({ tenantId: 1, name: 1 }, { unique: true });

export const SalaryTemplateModel: Model<SalaryTemplateDoc> =
  (mongoose.models['SalaryTemplate'] as Model<SalaryTemplateDoc>) ??
  mongoose.model<SalaryTemplateDoc>('SalaryTemplate', salaryTemplateSchema);

export interface SalaryRevisionDoc {
  tenantId: string;
  userId: Types.ObjectId;
  effectiveFrom: string;
  templateId: Types.ObjectId;
  templateName: string;
  ctcAnnual: number;
  overrides: Record<string, unknown>;
  breakdown: unknown;
  components: unknown[] | null;
  note: string | null;
  createdById: Types.ObjectId | null;
  createdAt: Date;
}

const salaryRevisionSchema = new Schema<SalaryRevisionDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    userId: { type: Schema.Types.ObjectId, required: true },
    effectiveFrom: { type: String, required: true },
    templateId: { type: Schema.Types.ObjectId, required: true },
    templateName: { type: String, required: true },
    ctcAnnual: { type: Number, required: true },
    overrides: { type: Schema.Types.Mixed, default: {} },
    breakdown: { type: Schema.Types.Mixed, required: true },
    components: { type: [Schema.Types.Mixed], default: null },
    note: { type: String, default: null },
    createdById: { type: Schema.Types.ObjectId, default: null },
    createdAt: { type: Date, required: true },
  },
  { collection: 'hr_salary_revisions', minimize: false },
);
salaryRevisionSchema.index({ tenantId: 1, userId: 1, effectiveFrom: 1 }, { unique: true });
salaryRevisionSchema.index({ tenantId: 1, templateId: 1 });

export const SalaryRevisionModel: Model<SalaryRevisionDoc> =
  (mongoose.models['SalaryRevision'] as Model<SalaryRevisionDoc>) ??
  mongoose.model<SalaryRevisionDoc>('SalaryRevision', salaryRevisionSchema);
