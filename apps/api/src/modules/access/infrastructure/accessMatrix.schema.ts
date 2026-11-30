import mongoose, { Schema, type Model } from 'mongoose';

/** One document: the roles & permissions matrix the Admin edits. */
export interface AccessMatrixDoc {
  key: 'matrix';
  matrix: unknown;
  updatedById: string | null;
  updatedAt: Date;
}

const schema = new Schema<AccessMatrixDoc>(
  {
    key: { type: String, required: true, unique: true },
    matrix: { type: Schema.Types.Mixed, required: true },
    updatedById: { type: String, default: null },
    updatedAt: { type: Date, required: true },
  },
  { collection: 'access_matrix', timestamps: false, minimize: false },
);

export const AccessMatrixModel: Model<AccessMatrixDoc> =
  (mongoose.models['AccessMatrix'] as Model<AccessMatrixDoc>) ??
  mongoose.model<AccessMatrixDoc>('AccessMatrix', schema);
