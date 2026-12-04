import mongoose, { Schema, type Model } from 'mongoose';
import {
  KNOWLEDGE_SOURCE_TYPES,
  KNOWLEDGE_VISIBILITIES,
  type KnowledgeSourceType,
  type KnowledgeVisibility,
} from '../domain/rag.types.js';

export interface AiKnowledgeChunkDoc {
  sourceType: KnowledgeSourceType;
  entityId: string;
  conversationId: string | null;
  subId: string | null;
  projectId: string | null;
  leadId: string | null;
  visibility: KnowledgeVisibility;
  containsMoney: boolean;
  title: string;
  text: string;
  contentHash: string;
  embedding: number[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const knowledgeChunkSchema = new Schema<AiKnowledgeChunkDoc>(
  {
    sourceType: { type: String, enum: KNOWLEDGE_SOURCE_TYPES, required: true },
    entityId: { type: String, required: true },
    conversationId: { type: String, default: null, index: true },
    subId: { type: String, default: null },
    projectId: { type: String, default: null, index: true },
    leadId: { type: String, default: null, index: true },
    visibility: { type: String, enum: KNOWLEDGE_VISIBILITIES, required: true },
    containsMoney: { type: Boolean, default: false },
    title: { type: String, required: true },
    text: { type: String, required: true },
    contentHash: { type: String, required: true },
    embedding: { type: [Number], default: [] },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true, collection: 'ai_knowledge_chunks' },
);

knowledgeChunkSchema.index({ sourceType: 1, entityId: 1, deletedAt: 1 });
knowledgeChunkSchema.index({ sourceType: 1, conversationId: 1, deletedAt: 1 });

export const AiKnowledgeChunkModel: Model<AiKnowledgeChunkDoc> =
  (mongoose.models['AiKnowledgeChunk'] as Model<AiKnowledgeChunkDoc>) ??
  mongoose.model<AiKnowledgeChunkDoc>('AiKnowledgeChunk', knowledgeChunkSchema);
