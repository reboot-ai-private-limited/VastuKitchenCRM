import mongoose, { Schema, type Model, type Types } from 'mongoose';
import {
  ASSISTANT_ACTION_STATUSES,
  ASSISTANT_APPROVAL_STATUSES,
  ASSISTANT_REF_KINDS,
  ASSISTANT_RISK_TIERS,
  SECTIONS,
  type AssistantCitationDto,
  type AssistantFeedbackRating,
  type AssistantFormRequestDto,
  type RoleName,
  type Section,
} from '@vastu/contracts';
import type {
  AiRunAction,
  AiRunStatus,
  AiWhatsappApprovalBinding,
} from '../domain/assistant.entities.js';

const whatsappApprovalBindingSubSchema = new Schema<AiWhatsappApprovalBinding>(
  {
    code: { type: String, required: true },
    approvalIds: { type: [String], default: [] },
    fullyDisplayed: { type: Boolean, required: true },
    createdAt: { type: Date, required: true },
  },
  { _id: false },
);

export interface AiConversationDoc {
  userId: Types.ObjectId;
  title: string;
  summary: string | null;
  summarizedThroughMessageId: string | null;
  whatsappApprovalBinding: AiWhatsappApprovalBinding | null;
  lastMessageAt: Date;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const aiConversationSchema = new Schema<AiConversationDoc>(
  {
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    title: { type: String, required: true },
    summary: { type: String, default: null },
    summarizedThroughMessageId: { type: String, default: null },
    whatsappApprovalBinding: { type: whatsappApprovalBindingSubSchema, default: null },
    lastMessageAt: { type: Date, required: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'ai_conversations' },
);
aiConversationSchema.index({ userId: 1, deletedAt: 1, lastMessageAt: -1 });

export const AiConversationModel: Model<AiConversationDoc> =
  (mongoose.models['AiConversation'] as Model<AiConversationDoc>) ??
  mongoose.model<AiConversationDoc>('AiConversation', aiConversationSchema);

const citationSubSchema = new Schema<AssistantCitationDto>(
  {
    kind: { type: String, enum: ASSISTANT_REF_KINDS, required: true },
    id: { type: String, required: true },
    label: { type: String, required: true },
    subId: { type: String },
  },
  { _id: false },
);

const runActionSubSchema = new Schema<AiRunAction>(
  {
    callId: { type: String, required: true },
    step: { type: Number, required: true },
    toolName: { type: String, required: true },
    riskTier: { type: String, enum: ASSISTANT_RISK_TIERS, required: true },
    status: { type: String, enum: ASSISTANT_ACTION_STATUSES, required: true },
    summary: { type: String, required: true },
    targetRef: { type: citationSubSchema },
    verifiedRefs: { type: [citationSubSchema], default: undefined },
    beforeSummary: { type: String },
    afterSummary: { type: String },
    errorCode: { type: String },
    errorMessage: { type: String },
    idempotencyKey: { type: String, required: true },
  },
  { _id: false },
);

export interface AiMessageDoc {
  conversationId: Types.ObjectId;
  runId: Types.ObjectId | null;
  role: 'user' | 'assistant';
  content: string;
  citations: AssistantCitationDto[];
  actionsTaken: AiRunAction[];
  partialFailures: AiRunAction[];
  pendingApprovalIds: string[];
  formRequests?: AssistantFormRequestDto[];
  feedback: { rating: AssistantFeedbackRating; reason: string | null } | null;
  createdAt: Date;
}

const aiMessageSchema = new Schema<AiMessageDoc>(
  {
    conversationId: { type: Schema.Types.ObjectId, required: true, index: true },
    runId: { type: Schema.Types.ObjectId, default: null },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    citations: { type: [citationSubSchema], default: [] },
    actionsTaken: { type: [runActionSubSchema], default: [] },
    partialFailures: { type: [runActionSubSchema], default: [] },
    pendingApprovalIds: { type: [String], default: [] },
    formRequests: { type: [Schema.Types.Mixed], default: [] },
    feedback: {
      type: new Schema(
        {
          rating: { type: String, enum: ['up', 'down'], required: true },
          reason: { type: String, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'ai_messages' },
);
aiMessageSchema.index({ conversationId: 1, createdAt: 1 });

export const AiMessageModel: Model<AiMessageDoc> =
  (mongoose.models['AiMessage'] as Model<AiMessageDoc>) ??
  mongoose.model<AiMessageDoc>('AiMessage', aiMessageSchema);

export interface AiRunDoc {
  conversationId: Types.ObjectId;
  userId: Types.ObjectId;
  userRole: RoleName;
  status: AiRunStatus;
  step: number;
  actions: AiRunAction[];
  startedAt: Date;
  finishedAt: Date | null;
}

const aiRunSchema = new Schema<AiRunDoc>(
  {
    conversationId: { type: Schema.Types.ObjectId, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    userRole: { type: String, required: true },
    status: {
      type: String,
      enum: ['RUNNING', 'AWAITING_APPROVAL', 'COMPLETED', 'PARTIAL', 'FAILED'],
      required: true,
    },
    step: { type: Number, default: 0 },
    actions: { type: [runActionSubSchema], default: [] },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: false, collection: 'ai_runs' },
);
aiRunSchema.index({ userId: 1, 'actions.idempotencyKey': 1 });
aiRunSchema.index({ conversationId: 1, startedAt: -1 });

export const AiRunModel: Model<AiRunDoc> =
  (mongoose.models['AiRun'] as Model<AiRunDoc>) ?? mongoose.model<AiRunDoc>('AiRun', aiRunSchema);

export interface AiPendingActionDoc {
  runId: Types.ObjectId;
  conversationId: Types.ObjectId;
  requestedById: Types.ObjectId;
  toolName: string;
  section: Section;
  frozenArgs: Record<string, unknown>;
  previewSummary: string;
  idempotencyKey: string;
  status: (typeof ASSISTANT_APPROVAL_STATUSES)[number];
  decidedById: Types.ObjectId | null;
  decidedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

const aiPendingActionSchema = new Schema<AiPendingActionDoc>(
  {
    runId: { type: Schema.Types.ObjectId, required: true, index: true },
    conversationId: { type: Schema.Types.ObjectId, required: true, index: true },
    requestedById: { type: Schema.Types.ObjectId, required: true },
    toolName: { type: String, required: true },
    section: { type: String, enum: SECTIONS, required: true },
    frozenArgs: { type: Schema.Types.Mixed, required: true },
    previewSummary: { type: String, required: true },
    idempotencyKey: { type: String, required: true },
    status: { type: String, enum: ASSISTANT_APPROVAL_STATUSES, default: 'PENDING' },
    decidedById: { type: Schema.Types.ObjectId, default: null },
    decidedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'ai_pending_actions' },
);

export const AiPendingActionModel: Model<AiPendingActionDoc> =
  (mongoose.models['AiPendingAction'] as Model<AiPendingActionDoc>) ??
  mongoose.model<AiPendingActionDoc>('AiPendingAction', aiPendingActionSchema);

export interface AiAuditLogDoc {
  userId: Types.ObjectId;
  userRole: RoleName;
  runId: Types.ObjectId;
  conversationId: Types.ObjectId;
  query: string;
  actions: AiRunAction[];
  retrievedChunkIds: string[];
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  createdAt: Date;
}

const aiAuditLogSchema = new Schema<AiAuditLogDoc>(
  {
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    userRole: { type: String, required: true },
    runId: { type: Schema.Types.ObjectId, required: true, index: true },
    conversationId: { type: Schema.Types.ObjectId, required: true },
    query: { type: String, required: true },
    actions: { type: [runActionSubSchema], default: [] },
    retrievedChunkIds: { type: [String], default: [] },
    promptTokens: { type: Number, required: true },
    completionTokens: { type: Number, required: true },
    latencyMs: { type: Number, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'ai_audit_logs' },
);

export const AiAuditLogModel: Model<AiAuditLogDoc> =
  (mongoose.models['AiAuditLog'] as Model<AiAuditLogDoc>) ??
  mongoose.model<AiAuditLogDoc>('AiAuditLog', aiAuditLogSchema);
