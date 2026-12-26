import mongoose, { Schema } from 'mongoose';

const designSchema = new Schema(
  {
    leadId: { type: Schema.Types.ObjectId, required: true, index: true },
    publicId: { type: String, required: true },
    choices: { type: Schema.Types.Mixed, required: true },
    model: { type: String, required: true },
    prompt: { type: String, required: true },
    createdById: { type: Schema.Types.ObjectId, required: true },
    sentAt: { type: Date, default: null },
    sentById: { type: Schema.Types.ObjectId, default: null },
    sentTo: { type: String, default: null },
  },
  { timestamps: true, collection: 'ai_designs' },
);

/** One row per generate request: who spent what, and the basis of the daily limit. */
const runSchema = new Schema(
  {
    leadId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    model: { type: String, required: true },
    images: { type: Number, required: true },
  },
  { timestamps: true, collection: 'ai_design_runs' },
);
runSchema.index({ createdAt: 1 });

export const AiDesignModel = mongoose.model('AiDesign', designSchema);
export const AiDesignRunModel = mongoose.model('AiDesignRun', runSchema);
