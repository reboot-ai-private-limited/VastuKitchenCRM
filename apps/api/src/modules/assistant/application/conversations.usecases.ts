import type {
  AssistantActionItemDto,
  AssistantConversationDetailDto,
  AssistantConversationListDto,
  AssistantConversationSummaryDto,
  AssistantMessageFeedbackBodyDto,
  AssistantMessageFeedbackDto,
  AssistantPendingApprovalDto,
  CreateAssistantConversationBodyDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type {
  AiActor,
  AiConversation,
  AiPendingAction,
  AiRunAction,
} from '../domain/assistant.entities.js';
import type { AssistantRepositoryPort } from '../domain/assistant.repository.port.js';

export function mapConversationSummary(c: AiConversation): AssistantConversationSummaryDto {
  return {
    id: c.id,
    title: c.title,
    lastMessageAt: c.lastMessageAt.toISOString(),
    createdAt: c.createdAt.toISOString(),
  };
}

export function mapActionItem(a: AiRunAction): AssistantActionItemDto {
  return {
    callId: a.callId,
    step: a.step,
    toolName: a.toolName,
    riskTier: a.riskTier,
    status: a.status,
    summary: a.summary,
    ...(a.targetRef ? { targetRef: a.targetRef } : {}),
    ...(a.errorCode ? { errorCode: a.errorCode } : {}),
    ...(a.errorMessage ? { errorMessage: a.errorMessage } : {}),
  };
}

export function mapPendingApproval(pa: AiPendingAction): AssistantPendingApprovalDto {
  return {
    id: pa.id,
    runId: pa.runId,
    conversationId: pa.conversationId,
    toolName: pa.toolName,
    section: pa.section,
    previewSummary: pa.previewSummary,
    status: pa.status,
    expiresAt: pa.expiresAt.toISOString(),
    createdAt: pa.createdAt.toISOString(),
  };
}

export class CreateConversationUseCase {
  constructor(private readonly repo: AssistantRepositoryPort) {}

  async execute(
    actor: AiActor,
    body: CreateAssistantConversationBodyDto,
  ): Promise<AssistantConversationSummaryDto> {
    const conv = await this.repo.createConversation({
      userId: actor.id,
      title: body.title?.trim() || 'New chat',
    });
    return mapConversationSummary(conv);
  }
}

export class ListConversationsUseCase {
  constructor(private readonly repo: AssistantRepositoryPort) {}

  async execute(actor: AiActor): Promise<AssistantConversationListDto> {
    const list = await this.repo.listConversationsForUser(actor.id);
    return { items: list.map(mapConversationSummary) };
  }
}

export class GetConversationUseCase {
  constructor(private readonly repo: AssistantRepositoryPort) {}

  async execute(actor: AiActor, conversationId: string): Promise<AssistantConversationDetailDto> {
    const conv = await this.repo.findConversationForUser(conversationId, actor.id);
    if (!conv) throw AppError.notFound('Conversation not found.');

    const messages = await this.repo.listMessages(conv.id);
    const approvalIds = [...new Set(messages.flatMap((m) => m.pendingApprovalIds))];
    const approvals = approvalIds.length
      ? await this.repo.findPendingActionsByIds(approvalIds)
      : [];
    const approvalsById = new Map(approvals.map((a) => [a.id, mapPendingApproval(a)]));

    return {
      conversation: mapConversationSummary(conv),
      messages: messages.map((m) => ({
        id: m.id,
        conversationId: m.conversationId,
        runId: m.runId,
        role: m.role,
        content: m.content,
        citations: m.citations,
        actionsTaken: m.actionsTaken.map(mapActionItem),
        partialFailures: m.partialFailures.map(mapActionItem),
        pendingApprovals: m.pendingApprovalIds.flatMap((id) => {
          const hit = approvalsById.get(id);
          return hit ? [hit] : [];
        }),
        ...(m.formRequests && m.formRequests.length > 0 ? { formRequests: m.formRequests } : {}),
        feedback: m.feedback,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }
}

export class DeleteConversationUseCase {
  constructor(private readonly repo: AssistantRepositoryPort) {}

  async execute(actor: AiActor, conversationId: string): Promise<{ deleted: true }> {
    const ok = await this.repo.softDeleteConversation(conversationId, actor.id);
    if (!ok) throw AppError.notFound('Conversation not found.');
    return { deleted: true };
  }
}

export class SubmitMessageFeedbackUseCase {
  constructor(private readonly repo: AssistantRepositoryPort) {}

  async execute(
    actor: AiActor,
    messageId: string,
    body: AssistantMessageFeedbackBodyDto,
  ): Promise<AssistantMessageFeedbackDto> {
    const msg = await this.repo.findMessageById(messageId);
    if (!msg || msg.role !== 'assistant') throw AppError.notFound('Message not found.');
    const conv = await this.repo.findConversationForUser(msg.conversationId, actor.id);
    if (!conv) throw AppError.notFound('Message not found.');

    const feedback: AssistantMessageFeedbackDto = {
      rating: body.rating,
      reason: body.reason?.trim() || null,
    };
    await this.repo.setMessageFeedback(msg.id, feedback);
    return feedback;
  }
}
