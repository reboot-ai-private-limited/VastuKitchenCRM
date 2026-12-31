import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { PROPOSAL_STATUSES, type CubicleQuoteDto, type ProposalTemplate } from '@vastu/contracts';

export interface ProposalDoc {
  number: string;
  leadId: Types.ObjectId;
  status: (typeof PROPOSAL_STATUSES)[number];
  customer: { name: string; phone: string; city: string | null; siteAddress: string | null };
  title: string;
  items: Array<{
    title: string;
    description: string | null;
    quantity: number;
    unit?: 'nos' | 'sq.ft' | 'r.ft' | 'unit' | 'set' | 'job' | 'lot' | null;
    unitPrice: number;
    lineTotal: number;
  }>;
  kind: 'BROCHURE' | 'FILES' | null;
  quotedAmount: number | null;
  files: Array<{
    id: string;
    name: string;
    kind: 'IMAGE' | 'VIDEO' | 'PDF' | 'DOC' | 'FILE';
    publicId: string;
    format: string | null;
    bytes: number | null;
    previewId?: string | undefined;
    resourceType: 'image' | 'video' | 'raw' | null;
    byId: string;
    at: Date;
  }>;
  cubicle?: CubicleQuoteDto | null;
  /** Absent on proposals made before product types. */
  productTypes?: string[];
  convertedAt?: Date | null;
  subtotal: number;
  discount: number;
  /** Absent on proposals made before GST existed (= 0). */
  gstPercent?: number | null;
  taxAmount?: number | null;
  total: number;
  notes: string | null;
  terms: string;
  /** Absent on proposals made before templates existed. */
  templateKey?: string | null;
  template?: ProposalTemplate | null;
  validUntil: Date | null;
  token: string;
  sentAt: Date | null;
  sentById: Types.ObjectId | null;
  firstSeenAt: Date | null;
  lastSeenAt: Date | null;
  seenCount: number;
  activeSeconds?: number;
  whatsappSends?: Array<{
    to: string;
    at: Date;
    byId: Types.ObjectId | null;
    messageId: string | null;
    requestId?: string | null;
  }>;
  createdById: Types.ObjectId;
  createdAt: Date;
}

const itemSchema = new Schema(
  {
    title: { type: String, required: true },
    description: { type: String, default: null },
    quantity: { type: Number, required: true },
    unit: { type: String, default: 'nos' },
    unitPrice: { type: Number, required: true },
    lineTotal: { type: Number, required: true },
  },
  { _id: false },
);

const schema = new Schema<ProposalDoc>(
  {
    number: { type: String, required: true, unique: true },
    leadId: { type: Schema.Types.ObjectId, required: true, index: true },
    status: { type: String, enum: PROPOSAL_STATUSES, required: true, default: 'DRAFT' },
    customer: {
      type: new Schema(
        {
          name: { type: String, required: true },
          phone: { type: String, required: true },
          city: { type: String, default: null },
          siteAddress: { type: String, default: null },
        },
        { _id: false },
      ),
      required: true,
    },
    title: { type: String, required: true },
    items: { type: [itemSchema], default: [] },
    kind: { type: String, enum: ['BROCHURE', 'FILES', null], default: 'BROCHURE' },
    quotedAmount: { type: Number, default: null, min: 0 },
    files: {
      type: [
        new Schema(
          {
            id: { type: String, required: true },
            name: { type: String, required: true },
            kind: { type: String, enum: ['IMAGE', 'VIDEO', 'PDF', 'DOC', 'FILE'], required: true },
            publicId: { type: String, required: true },
            format: { type: String, default: null },
            bytes: { type: Number, default: null },
            previewId: String,
            resourceType: { type: String, enum: ['image', 'video', 'raw', null], default: null },
            byId: { type: String, required: true },
            at: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    cubicle: { type: Schema.Types.Mixed, default: null },
    productTypes: { type: [String], default: [] },
    convertedAt: { type: Date, default: null },
    subtotal: { type: Number, required: true },
    discount: { type: Number, required: true },
    gstPercent: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    total: { type: Number, required: true },
    notes: { type: String, default: null },
    terms: { type: String, default: '' },
    templateKey: { type: String, default: null },
    template: { type: Schema.Types.Mixed, default: null },
    validUntil: { type: Date, default: null },
    token: { type: String, required: true, unique: true },
    sentAt: { type: Date, default: null },
    sentById: { type: Schema.Types.ObjectId, default: null },
    firstSeenAt: { type: Date, default: null },
    lastSeenAt: { type: Date, default: null },
    activeSeconds: { type: Number, min: 0 },
    seenCount: { type: Number, default: 0 },
    whatsappSends: {
      type: [
        new Schema(
          {
            to: { type: String, required: true },
            at: { type: Date, required: true },
            byId: { type: Schema.Types.ObjectId, default: null },
            messageId: { type: String, default: null },
            requestId: { type: String, default: null },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    createdById: { type: Schema.Types.ObjectId, required: true, index: true },
  },
  { timestamps: true },
);
schema.index({ status: 1, sentAt: 1 });

export const ProposalModel: Model<ProposalDoc> =
  (mongoose.models['Proposal'] as Model<ProposalDoc>) ??
  mongoose.model<ProposalDoc>('Proposal', schema);
