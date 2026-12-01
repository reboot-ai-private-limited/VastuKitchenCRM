import mongoose, { Schema, type Model } from 'mongoose';
import { DEFAULT_TENANT } from './hrSettings.schemas.js';

/** Holidays: a date, a name, and the states it applies to (none = everyone). */
export interface HolidayDoc {
  tenantId: string;
  date: string;
  name: string;
  states: string[];
  optional: boolean;
}

const holidaySchema = new Schema<HolidayDoc>(
  {
    tenantId: { type: String, required: true, default: DEFAULT_TENANT },
    date: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    states: { type: [String], default: [] },
    optional: { type: Boolean, default: false },
  },
  { collection: 'hr_holidays' },
);
holidaySchema.index({ tenantId: 1, date: 1, name: 1 }, { unique: true });

export const HolidayModel: Model<HolidayDoc> =
  (mongoose.models['HrHoliday'] as Model<HolidayDoc>) ?? mongoose.model<HolidayDoc>('HrHoliday', holidaySchema);
