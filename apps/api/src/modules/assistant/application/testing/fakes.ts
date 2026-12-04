import type {
  AssistantApprovalStatus,
  AssistantCitationDto,
  AssistantFormRequestDto,
  RoleName,
} from '@vastu/contracts';
import type {
  AiAuditLogEntry,
  AiConversation,
  AiMessage,
  AiMessageFeedback,
  AiPendingAction,
  AiRun,
  AiRunAction,
  AiRunStatus,
} from '../../domain/assistant.entities.js';
import type {
  AppendAiMessageInput,
  AssistantRepositoryPort,
  CreatePendingActionInput,
  UpdateConversationPatch,
} from '../../domain/assistant.repository.port.js';
import type { LlmCompletionInput, LlmCompletionResult, LlmPort } from '../../domain/llm.port.js';

export class ScriptedLlmAdapter implements LlmPort {
  readonly calls: LlmCompletionInput[] = [];
  private cursor = 0;

  constructor(private readonly responses: LlmCompletionResult[]) {}

  isConfigured(): boolean {
    return true;
  }

  async complete(input: LlmCompletionInput): Promise<LlmCompletionResult> {
    this.calls.push(input);
    const next = this.responses[this.cursor];
    if (!next) {
      throw new Error(`ScriptedLlmAdapter exhausted after ${this.cursor} calls`);
    }
    this.cursor += 1;
    return next;
  }
}

export class FakeAssistantRepository implements AssistantRepositoryPort {
  conversations = new Map<string, AiConversation>();
  messages = new Map<string, AiMessage>();
  runs = new Map<string, AiRun>();
  pendingActions = new Map<string, AiPendingAction>();
  auditLogs: AiAuditLogEntry[] = [];
  failAppendMessage: Error | null = null;
  private seq = 1;

  private nextId(prefix: string): string {
    return `${prefix}_${this.seq++}`;
  }

  async createConversation(input: { userId: string; title: string }): Promise<AiConversation> {
    const now = new Date();
    const conv: AiConversation = {
      id: this.nextId('conv'),
      userId: input.userId,
      title: input.title,
      summary: null,
      summarizedThroughMessageId: null,
      whatsappApprovalBinding: null,
      lastMessageAt: now,
      deletedAt: null,
      createdAt: now,
    };
    this.conversations.set(conv.id, conv);
    return conv;
  }

  async listConversationsForUser(userId: string): Promise<AiConversation[]> {
    return [...this.conversations.values()]
      .filter((c) => c.userId === userId && c.deletedAt === null)
      .sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
  }

  async findConversationForUser(
    conversationId: string,
    userId: string,
  ): Promise<AiConversation | null> {
    const conv = this.conversations.get(conversationId);
    if (!conv || conv.userId !== userId || conv.deletedAt !== null) return null;
    return conv;
  }

  async updateConversation(conversationId: string, patch: UpdateConversationPatch): Promise<void> {
    const conv = this.conversations.get(conversationId);
    if (!conv) return;
    if (patch.title !== undefined) conv.title = patch.title;
    if (patch.summary !== undefined) conv.summary = patch.summary;
    if (patch.summarizedThroughMessageId !== undefined) {
      conv.summarizedThroughMessageId = patch.summarizedThroughMessageId;
    }
    if (patch.whatsappApprovalBinding !== undefined) {
      conv.whatsappApprovalBinding = patch.whatsappApprovalBinding;
    }
    if (patch.lastMessageAt !== undefined) conv.lastMessageAt = patch.lastMessageAt;
  }

  async softDeleteConversation(conversationId: string, userId: string): Promise<boolean> {
    const conv = this.conversations.get(conversationId);
    if (!conv || conv.userId !== userId || conv.deletedAt !== null) return false;
    conv.deletedAt = new Date();
    return true;
  }

  async appendMessage(input: AppendAiMessageInput): Promise<AiMessage> {
    if (this.failAppendMessage) {
      throw this.failAppendMessage;
    }
    const msg: AiMessage = {
      id: this.nextId('msg'),
      conversationId: input.conversationId,
      runId: input.runId,
      role: input.role,
      content: input.content,
      citations: input.citations,
      actionsTaken: input.actionsTaken,
      partialFailures: input.partialFailures,
      pendingApprovalIds: input.pendingApprovalIds,
      formRequests: input.formRequests ? structuredClone(input.formRequests) : [],
      feedback: null,
      createdAt: new Date(),
    };
    this.messages.set(msg.id, msg);
    return msg;
  }

  async listMessages(conversationId: string): Promise<AiMessage[]> {
    return [...this.messages.values()]
      .filter((m) => m.conversationId === conversationId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async findMessageById(messageId: string): Promise<AiMessage | null> {
    return this.messages.get(messageId) ?? null;
  }

  async setMessageFeedback(messageId: string, feedback: AiMessageFeedback): Promise<void> {
    const msg = this.messages.get(messageId);
    if (msg) msg.feedback = feedback;
  }

  async updateMessageForms(
    messageId: string,
    patch: {
      formRequests: AssistantFormRequestDto[];
      actionsTaken?: AiRunAction[];
      citations?: AssistantCitationDto[];
    },
  ): Promise<AiMessage | null> {
    const msg = this.messages.get(messageId);
    if (!msg) return null;
    msg.formRequests = structuredClone(patch.formRequests);
    if (patch.actionsTaken) msg.actionsTaken = structuredClone(patch.actionsTaken);
    if (patch.citations) msg.citations = structuredClone(patch.citations);
    return { ...msg };
  }

  async createRun(input: {
    conversationId: string;
    userId: string;
    userRole: RoleName;
  }): Promise<AiRun> {
    const run: AiRun = {
      id: this.nextId('run'),
      conversationId: input.conversationId,
      userId: input.userId,
      userRole: input.userRole,
      status: 'RUNNING',
      step: 0,
      actions: [],
      startedAt: new Date(),
      finishedAt: null,
    };
    this.runs.set(run.id, run);
    return run;
  }

  async updateRun(
    runId: string,
    patch: {
      status?: AiRunStatus;
      step?: number;
      actions?: AiRunAction[];
      finishedAt?: Date | null;
    },
  ): Promise<void> {
    const run = this.runs.get(runId);
    if (!run) return;
    if (patch.status !== undefined) run.status = patch.status;
    if (patch.step !== undefined) run.step = patch.step;
    if (patch.actions !== undefined) run.actions = [...patch.actions];
    if (patch.finishedAt !== undefined) run.finishedAt = patch.finishedAt;
  }

  async recordRunAction(runId: string, action: AiRunAction): Promise<AiRun | null> {
    const run = this.runs.get(runId);
    if (!run) return null;
    const idx = run.actions.findIndex((a) => a.idempotencyKey === action.idempotencyKey);
    if (idx >= 0) {
      run.actions[idx] = action;
    } else {
      run.actions.push(action);
    }
    return run;
  }

  async findRunById(runId: string): Promise<AiRun | null> {
    return this.runs.get(runId) ?? null;
  }

  async findLatestRunForConversation(conversationId: string): Promise<AiRun | null> {
    const matching = [...this.runs.values()].filter((r) => r.conversationId === conversationId);
    if (!matching.length) return null;
    return matching[matching.length - 1] ?? null;
  }

  async findSucceededActionByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<AiRunAction | null> {
    for (const run of this.runs.values()) {
      if (run.userId !== userId) continue;
      const hit = run.actions.find(
        (a) => a.idempotencyKey === idempotencyKey && a.status === 'SUCCEEDED',
      );
      if (hit) return hit;
    }
    return null;
  }

  async findActionByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<AiRunAction | null> {
    const runs = [...this.runs.values()].reverse();
    for (const run of runs) {
      if (run.userId !== userId) continue;
      const hit = run.actions.find(
        (a) =>
          a.idempotencyKey === idempotencyKey &&
          (a.status === 'SUCCEEDED' || a.status === 'UNKNOWN'),
      );
      if (hit) return hit;
    }
    return null;
  }

  async createPendingAction(input: CreatePendingActionInput): Promise<AiPendingAction> {
    const pa: AiPendingAction = {
      id: this.nextId('pa'),
      runId: input.runId,
      conversationId: input.conversationId,
      requestedById: input.requestedById,
      toolName: input.toolName,
      section: input.section,
      frozenArgs: input.frozenArgs,
      previewSummary: input.previewSummary,
      idempotencyKey: input.idempotencyKey,
      status: 'PENDING',
      decidedById: null,
      decidedAt: null,
      expiresAt: input.expiresAt,
      createdAt: new Date(),
    };
    this.pendingActions.set(pa.id, pa);
    return pa;
  }

  async findPendingActionById(id: string): Promise<AiPendingAction | null> {
    return this.pendingActions.get(id) ?? null;
  }

  async findPendingActionsByIds(ids: string[]): Promise<AiPendingAction[]> {
    return ids.flatMap((id) => {
      const hit = this.pendingActions.get(id);
      return hit ? [hit] : [];
    });
  }

  async findPendingActionsByRunId(runId: string): Promise<AiPendingAction[]> {
    return [...this.pendingActions.values()].filter((p) => p.runId === runId);
  }

  async claimPendingActionForConfirm(
    id: string,
    actorId: string,
    now: Date,
  ): Promise<AiPendingAction | null> {
    const pa = this.pendingActions.get(id);
    if (!pa) return null;
    if (pa.status !== 'PENDING' && pa.status !== 'UNKNOWN') return null;
    if (now.getTime() >= pa.expiresAt.getTime()) return null;
    pa.status = 'APPROVED';
    pa.decidedById = actorId;
    pa.decidedAt = now;
    return { ...pa };
  }

  async claimPendingActionForReject(
    id: string,
    actorId: string,
    now: Date,
  ): Promise<AiPendingAction | null> {
    const pa = this.pendingActions.get(id);
    if (!pa) return null;
    if (pa.status !== 'PENDING') return null;
    if (now.getTime() >= pa.expiresAt.getTime()) return null;
    pa.status = 'REJECTED';
    pa.decidedById = actorId;
    pa.decidedAt = now;
    return { ...pa };
  }

  async expirePendingActionIfPending(
    id: string,
    actorId: string,
    now: Date,
  ): Promise<AiPendingAction | null> {
    const pa = this.pendingActions.get(id);
    if (!pa) return null;
    if (pa.status !== 'PENDING' || now.getTime() < pa.expiresAt.getTime()) return null;
    pa.status = 'EXPIRED';
    pa.decidedById = actorId;
    pa.decidedAt = now;
    return { ...pa };
  }

  async updatePendingActionStatus(
    id: string,
    patch: { status: AssistantApprovalStatus; decidedById?: string; decidedAt?: Date },
  ): Promise<AiPendingAction | null> {
    const pa = this.pendingActions.get(id);
    if (!pa) return null;
    pa.status = patch.status;
    if (patch.decidedById !== undefined) pa.decidedById = patch.decidedById;
    if (patch.decidedAt !== undefined) pa.decidedAt = patch.decidedAt;
    return { ...pa };
  }

  async appendAuditLog(entry: Omit<AiAuditLogEntry, 'id' | 'createdAt'>): Promise<AiAuditLogEntry> {
    const full: AiAuditLogEntry = {
      ...entry,
      id: this.nextId('audit'),
      createdAt: new Date(),
    };
    this.auditLogs.push(full);
    return full;
  }

  async sumTokensSince(since: Date): Promise<number> {
    const sinceMs = since.getTime();
    let sum = 0;
    for (const log of this.auditLogs) {
      if (log.createdAt.getTime() >= sinceMs) {
        sum += log.promptTokens + log.completionTokens;
      }
    }
    return sum;
  }
}
