import mongoose, { Schema, type Model } from 'mongoose';

/** One document: the weekly-off rule per role (the company default lives in Settings). */
export interface WeeklyOffRulesDoc {
  key: 'roles';
  byRole: Record<string, string | null>;
}

const schema = new Schema<WeeklyOffRulesDoc>(
  {
    key: { type: String, required: true, unique: true },
    byRole: { type: Schema.Types.Mixed, default: {} },
  },
  { collection: 'hr_weekly_off', minimize: false },
);

export const WeeklyOffRulesModel: Model<WeeklyOffRulesDoc> =
  (mongoose.models['HrWeeklyOff'] as Model<WeeklyOffRulesDoc>) ??
  mongoose.model<WeeklyOffRulesDoc>('HrWeeklyOff', schema);
