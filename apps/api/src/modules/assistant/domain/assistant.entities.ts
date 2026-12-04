import type {
  AssistantActionStatus,
  AssistantApprovalStatus,
  AssistantCitationDto,
  AssistantFeedbackRating,
  AssistantFormRequestDto,
  AssistantRiskTier,
  RoleName,
  Section,
} from '@vastu/contracts';

export interface AiActor {
  id: string;
  role: RoleName;
  isLead: boolean;
}

export interface AiWhatsappApprovalBinding {
  code: string;
  approvalIds: string[];
  fullyDisplayed: boolean;
  createdAt: Date;
}

export interface AiConversation {
  id: string;
  userId: string;
  title: string;
  summary: string | null;
  summarizedThroughMessageId: string | null;
  whatsappApprovalBinding: AiWhatsappApprovalBinding | null;
  lastMessageAt: Date;
  deletedAt: Date | null;
  createdAt: Date;
}

export interface AiRunAction {
  callId: string;
  step: number;
  toolName: string;
  riskTier: AssistantRiskTier;
  status: AssistantActionStatus;
  summary: string;
  targetRef?: AssistantCitationDto;
  verifiedRefs?: AssistantCitationDto[];
  beforeSummary?: string;
  afterSummary?: string;
  errorCode?: string;
  errorMessage?: string;
  idempotencyKey: string;
}

export type AiRunStatus = 'RUNNING' | 'AWAITING_APPROVAL' | 'COMPLETED' | 'PARTIAL' | 'FAILED';

export interface AiRun {
  id: string;
  conversationId: string;
  userId: string;
  userRole: RoleName;
  status: AiRunStatus;
  step: number;
  actions: AiRunAction[];
  startedAt: Date;
  finishedAt: Date | null;
}

export interface AiPendingAction {
  id: string;
  runId: string;
  conversationId: string;
  requestedById: string;
  toolName: string;
  section: Section;
  frozenArgs: Record<string, unknown>;
  previewSummary: string;
  idempotencyKey: string;
  status: AssistantApprovalStatus;
  decidedById: string | null;
  decidedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

export interface AiMessageFeedback {
  rating: AssistantFeedbackRating;
  reason: string | null;
}

export interface AiMessage {
  id: string;
  conversationId: string;
  runId: string | null;
  role: 'user' | 'assistant';
  content: string;
  citations: AssistantCitationDto[];
  actionsTaken: AiRunAction[];
  partialFailures: AiRunAction[];
  pendingApprovalIds: string[];
  formRequests?: AssistantFormRequestDto[];
  feedback: AiMessageFeedback | null;
  createdAt: Date;
}

export interface AiAuditLogEntry {
  id: string;
  userId: string;
  userRole: RoleName;
  runId: string;
  conversationId: string;
  query: string;
  actions: AiRunAction[];
  retrievedChunkIds: string[];
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  createdAt: Date;
}

export function deriveRunStatus(
  actions: readonly AiRunAction[],
  approvals: readonly Pick<AiPendingAction, 'status'>[] = [],
): AiRunStatus {
  const hasOpenApproval = approvals.some(
    (a) => a.status === 'PENDING' || a.status === 'APPROVED',
  );
  if (hasOpenApproval) return 'AWAITING_APPROVAL';

  const resolved = actions.filter((a) => a.status !== 'PENDING_APPROVAL');
  if (resolved.length === 0) {
    if (approvals.length === 0) return 'COMPLETED';
    if (approvals.every((a) => a.status === 'EXECUTED')) return 'COMPLETED';
    if (
      approvals.some((a) => a.status === 'FAILED') &&
      !approvals.some((a) => a.status === 'EXECUTED' || a.status === 'UNKNOWN' || a.status === 'REJECTED')
    ) {
      return 'FAILED';
    }
    return 'PARTIAL';
  }

  const succeeded = resolved.filter((a) => a.status === 'SUCCEEDED').length;
  const failed = resolved.filter((a) => a.status === 'FAILED').length;
  const unknown = resolved.filter((a) => a.status === 'UNKNOWN').length;
  const skipped = resolved.filter((a) => a.status === 'SKIPPED').length;
  const nonExecutedApproval = approvals.some(
    (a) =>
      a.status === 'REJECTED' ||
      a.status === 'EXPIRED' ||
      a.status === 'FAILED' ||
      a.status === 'UNKNOWN',
  );

  if (failed === 0 && unknown === 0 && skipped === 0 && !nonExecutedApproval) {
    return 'COMPLETED';
  }
  if (succeeded === 0 && unknown === 0 && skipped === 0 && failed > 0) {
    return 'FAILED';
  }
  return 'PARTIAL';
}
