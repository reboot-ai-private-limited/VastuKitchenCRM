import type {
  AiAuditLogEntry,
  AiConversation,
  AiMessage,
  AiMessageFeedback,
  AiPendingAction,
  AiRun,
  AiRunAction,
  AiRunStatus,
  AiWhatsappApprovalBinding,
} from './assistant.entities.js';
import type {
  AssistantApprovalStatus,
  AssistantCitationDto,
  AssistantFormRequestDto,
  RoleName,
  Section,
} from '@vastu/contracts';

export interface AppendAiMessageInput {
  conversationId: string;
  runId: string | null;
  role: 'user' | 'assistant';
  content: string;
  citations: AiMessage['citations'];
  actionsTaken: AiRunAction[];
  partialFailures: AiRunAction[];
  pendingApprovalIds: string[];
  formRequests?: AssistantFormRequestDto[];
}

export interface CreatePendingActionInput {
  runId: string;
  conversationId: string;
  requestedById: string;
  toolName: string;
  section: Section;
  frozenArgs: Record<string, unknown>;
  previewSummary: string;
  idempotencyKey: string;
  expiresAt: Date;
}

export interface UpdateConversationPatch {
  title?: string;
  summary?: string | null;
  summarizedThroughMessageId?: string | null;
  whatsappApprovalBinding?: AiWhatsappApprovalBinding | null;
  lastMessageAt?: Date;
}

export interface AssistantRepositoryPort {
  createConversation(input: { userId: string; title: string }): Promise<AiConversation>;
  listConversationsForUser(userId: string): Promise<AiConversation[]>;
  findConversationForUser(conversationId: string, userId: string): Promise<AiConversation | null>;
  updateConversation(conversationId: string, patch: UpdateConversationPatch): Promise<void>;
  softDeleteConversation(conversationId: string, userId: string): Promise<boolean>;

  appendMessage(input: AppendAiMessageInput): Promise<AiMessage>;
  listMessages(conversationId: string): Promise<AiMessage[]>;
  findMessageById(messageId: string): Promise<AiMessage | null>;
  setMessageFeedback(messageId: string, feedback: AiMessageFeedback): Promise<void>;
  updateMessageForms(
    messageId: string,
    patch: {
      formRequests: AssistantFormRequestDto[];
      actionsTaken?: AiRunAction[];
      citations?: AssistantCitationDto[];
    },
  ): Promise<AiMessage | null>;

  createRun(input: {
    conversationId: string;
    userId: string;
    userRole: RoleName;
  }): Promise<AiRun>;
  updateRun(
    runId: string,
    patch: {
      status?: AiRunStatus;
      step?: number;
      actions?: AiRunAction[];
      finishedAt?: Date | null;
    },
  ): Promise<void>;
  recordRunAction(runId: string, action: AiRunAction): Promise<AiRun | null>;
  findRunById(runId: string): Promise<AiRun | null>;
  findLatestRunForConversation(conversationId: string): Promise<AiRun | null>;
  findSucceededActionByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<AiRunAction | null>;
  findActionByIdempotencyKey(userId: string, idempotencyKey: string): Promise<AiRunAction | null>;

  createPendingAction(input: CreatePendingActionInput): Promise<AiPendingAction>;
  findPendingActionById(id: string): Promise<AiPendingAction | null>;
  findPendingActionsByIds(ids: string[]): Promise<AiPendingAction[]>;
  findPendingActionsByRunId(runId: string): Promise<AiPendingAction[]>;
  claimPendingActionForConfirm(
    id: string,
    actorId: string,
    now: Date,
  ): Promise<AiPendingAction | null>;
  claimPendingActionForReject(
    id: string,
    actorId: string,
    now: Date,
  ): Promise<AiPendingAction | null>;
  expirePendingActionIfPending(
    id: string,
    actorId: string,
    now: Date,
  ): Promise<AiPendingAction | null>;
  updatePendingActionStatus(
    id: string,
    patch: { status: AssistantApprovalStatus; decidedById?: string; decidedAt?: Date },
  ): Promise<AiPendingAction | null>;

  appendAuditLog(entry: Omit<AiAuditLogEntry, 'id' | 'createdAt'>): Promise<AiAuditLogEntry>;
  sumTokensSince(since: Date): Promise<number>;
}
