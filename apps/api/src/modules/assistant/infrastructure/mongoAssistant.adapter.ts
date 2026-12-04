import mongoose from 'mongoose';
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
} from '../domain/assistant.entities.js';
import type {
  AppendAiMessageInput,
  AssistantRepositoryPort,
  CreatePendingActionInput,
  UpdateConversationPatch,
} from '../domain/assistant.repository.port.js';
import {
  AiAuditLogModel,
  AiConversationModel,
  AiMessageModel,
  AiPendingActionModel,
  AiRunModel,
  type AiConversationDoc,
  type AiMessageDoc,
  type AiPendingActionDoc,
  type AiRunDoc,
} from './assistant.schemas.js';

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const validOid = (id: string) => mongoose.Types.ObjectId.isValid(id);

function toConv(doc: AiConversationDoc & { _id: mongoose.Types.ObjectId }): AiConversation {
  return {
    id: doc._id.toHexString(),
    userId: doc.userId.toHexString(),
    title: doc.title,
    summary: doc.summary ?? null,
    summarizedThroughMessageId: doc.summarizedThroughMessageId ?? null,
    whatsappApprovalBinding: doc.whatsappApprovalBinding ?? null,
    lastMessageAt: doc.lastMessageAt,
    deletedAt: doc.deletedAt,
    createdAt: doc.createdAt,
  };
}

function toMsg(doc: AiMessageDoc & { _id: mongoose.Types.ObjectId }): AiMessage {
  return {
    id: doc._id.toHexString(),
    conversationId: doc.conversationId.toHexString(),
    runId: doc.runId ? doc.runId.toHexString() : null,
    role: doc.role,
    content: doc.content,
    citations: doc.citations ?? [],
    actionsTaken: doc.actionsTaken ?? [],
    partialFailures: doc.partialFailures ?? [],
    pendingApprovalIds: doc.pendingApprovalIds ?? [],
    formRequests: doc.formRequests ?? [],
    feedback: doc.feedback ?? null,
    createdAt: doc.createdAt,
  };
}

function toRun(doc: AiRunDoc & { _id: mongoose.Types.ObjectId }): AiRun {
  return {
    id: doc._id.toHexString(),
    conversationId: doc.conversationId.toHexString(),
    userId: doc.userId.toHexString(),
    userRole: doc.userRole,
    status: doc.status,
    step: doc.step,
    actions: doc.actions ?? [],
    startedAt: doc.startedAt,
    finishedAt: doc.finishedAt,
  };
}

function toPending(doc: AiPendingActionDoc & { _id: mongoose.Types.ObjectId }): AiPendingAction {
  return {
    id: doc._id.toHexString(),
    runId: doc.runId.toHexString(),
    conversationId: doc.conversationId.toHexString(),
    requestedById: doc.requestedById.toHexString(),
    toolName: doc.toolName,
    section: doc.section,
    frozenArgs: doc.frozenArgs,
    previewSummary: doc.previewSummary,
    idempotencyKey: doc.idempotencyKey,
    status: doc.status,
    decidedById: doc.decidedById ? doc.decidedById.toHexString() : null,
    decidedAt: doc.decidedAt,
    expiresAt: doc.expiresAt,
    createdAt: doc.createdAt,
  };
}

export class MongoAssistantAdapter implements AssistantRepositoryPort {
  async createConversation(input: { userId: string; title: string }): Promise<AiConversation> {
    const doc = await AiConversationModel.create({
      userId: oid(input.userId),
      title: input.title,
      summary: null,
      summarizedThroughMessageId: null,
      whatsappApprovalBinding: null,
      lastMessageAt: new Date(),
      deletedAt: null,
    });
    return toConv(doc);
  }

  async listConversationsForUser(userId: string): Promise<AiConversation[]> {
    const docs = await AiConversationModel.find({
      userId: oid(userId),
      deletedAt: null,
    })
      .sort({ lastMessageAt: -1, _id: -1 })
      .limit(100)
      .lean();
    return docs.map(toConv);
  }

  async findConversationForUser(
    conversationId: string,
    userId: string,
  ): Promise<AiConversation | null> {
    if (!validOid(conversationId)) return null;
    const doc = await AiConversationModel.findOne({
      _id: oid(conversationId),
      userId: oid(userId),
      deletedAt: null,
    }).lean();
    return doc ? toConv(doc) : null;
  }

  async updateConversation(conversationId: string, patch: UpdateConversationPatch): Promise<void> {
    if (!validOid(conversationId)) return;
    await AiConversationModel.updateOne({ _id: oid(conversationId) }, { $set: patch });
  }

  async softDeleteConversation(conversationId: string, userId: string): Promise<boolean> {
    if (!validOid(conversationId)) return false;
    const res = await AiConversationModel.updateOne(
      { _id: oid(conversationId), userId: oid(userId), deletedAt: null },
      { $set: { deletedAt: new Date() } },
    );
    return res.modifiedCount > 0;
  }

  async appendMessage(input: AppendAiMessageInput): Promise<AiMessage> {
    const doc = await AiMessageModel.create({
      conversationId: oid(input.conversationId),
      runId: input.runId ? oid(input.runId) : null,
      role: input.role,
      content: input.content,
      citations: input.citations,
      actionsTaken: input.actionsTaken,
      partialFailures: input.partialFailures,
      pendingApprovalIds: input.pendingApprovalIds,
      formRequests: input.formRequests ?? [],
      feedback: null,
    });
    return toMsg(doc);
  }

  async listMessages(conversationId: string): Promise<AiMessage[]> {
    if (!validOid(conversationId)) return [];
    const docs = await AiMessageModel.find({ conversationId: oid(conversationId) })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    return docs.map(toMsg);
  }

  async findMessageById(messageId: string): Promise<AiMessage | null> {
    if (!validOid(messageId)) return null;
    const doc = await AiMessageModel.findById(oid(messageId)).lean();
    return doc ? toMsg(doc) : null;
  }

  async setMessageFeedback(messageId: string, feedback: AiMessageFeedback): Promise<void> {
    if (!validOid(messageId)) return;
    await AiMessageModel.updateOne({ _id: oid(messageId) }, { $set: { feedback } });
  }

  async updateMessageForms(
    messageId: string,
    patch: {
      formRequests: AssistantFormRequestDto[];
      actionsTaken?: AiRunAction[];
      citations?: AssistantCitationDto[];
    },
  ): Promise<AiMessage | null> {
    if (!validOid(messageId)) return null;
    const doc = await AiMessageModel.findOneAndUpdate(
      { _id: oid(messageId) },
      {
        $set: {
          formRequests: patch.formRequests,
          ...(patch.actionsTaken ? { actionsTaken: patch.actionsTaken } : {}),
          ...(patch.citations ? { citations: patch.citations } : {}),
        },
      },
      { new: true },
    ).lean();
    return doc ? toMsg(doc) : null;
  }

  async createRun(input: {
    conversationId: string;
    userId: string;
    userRole: RoleName;
  }): Promise<AiRun> {
    const doc = await AiRunModel.create({
      conversationId: oid(input.conversationId),
      userId: oid(input.userId),
      userRole: input.userRole,
      status: 'RUNNING',
      step: 0,
      actions: [],
      startedAt: new Date(),
      finishedAt: null,
    });
    return toRun(doc);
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
    if (!validOid(runId)) return;
    await AiRunModel.updateOne({ _id: oid(runId) }, { $set: patch });
  }

  async recordRunAction(runId: string, action: AiRunAction): Promise<AiRun | null> {
    if (!validOid(runId)) return null;
    const replaced = await AiRunModel.findOneAndUpdate(
      { _id: oid(runId), 'actions.idempotencyKey': action.idempotencyKey },
      { $set: { 'actions.$': action } },
      { new: true },
    ).lean();
    if (replaced) return toRun(replaced);

    const pushed = await AiRunModel.findOneAndUpdate(
      { _id: oid(runId) },
      { $push: { actions: action } },
      { new: true },
    ).lean();
    return pushed ? toRun(pushed) : null;
  }

  async findRunById(runId: string): Promise<AiRun | null> {
    if (!validOid(runId)) return null;
    const doc = await AiRunModel.findById(oid(runId)).lean();
    return doc ? toRun(doc) : null;
  }

  async findLatestRunForConversation(conversationId: string): Promise<AiRun | null> {
    if (!validOid(conversationId)) return null;
    const doc = await AiRunModel.findOne({ conversationId: oid(conversationId) })
      .sort({ startedAt: -1, _id: -1 })
      .lean();
    return doc ? toRun(doc) : null;
  }

  async findSucceededActionByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<AiRunAction | null> {
    if (!validOid(userId)) return null;
    const doc = await AiRunModel.findOne({
      userId: oid(userId),
      actions: { $elemMatch: { idempotencyKey, status: 'SUCCEEDED' } },
    }).lean();
    if (!doc) return null;
    return (
      doc.actions.find((a) => a.idempotencyKey === idempotencyKey && a.status === 'SUCCEEDED') ??
      null
    );
  }

  async findActionByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<AiRunAction | null> {
    if (!validOid(userId)) return null;
    const doc = await AiRunModel.findOne({
      userId: oid(userId),
      actions: { $elemMatch: { idempotencyKey, status: { $in: ['SUCCEEDED', 'UNKNOWN'] } } },
    })
      .sort({ startedAt: -1, _id: -1 })
      .lean();
    if (!doc) return null;
    return (
      doc.actions.find(
        (a) =>
          a.idempotencyKey === idempotencyKey &&
          (a.status === 'SUCCEEDED' || a.status === 'UNKNOWN'),
      ) ?? null
    );
  }

  async createPendingAction(input: CreatePendingActionInput): Promise<AiPendingAction> {
    const doc = await AiPendingActionModel.create({
      runId: oid(input.runId),
      conversationId: oid(input.conversationId),
      requestedById: oid(input.requestedById),
      toolName: input.toolName,
      section: input.section,
      frozenArgs: input.frozenArgs,
      previewSummary: input.previewSummary,
      idempotencyKey: input.idempotencyKey,
      status: 'PENDING',
      decidedById: null,
      decidedAt: null,
      expiresAt: input.expiresAt,
    });
    return toPending(doc);
  }

  async findPendingActionById(id: string): Promise<AiPendingAction | null> {
    if (!validOid(id)) return null;
    const doc = await AiPendingActionModel.findById(oid(id)).lean();
    return doc ? toPending(doc) : null;
  }

  async findPendingActionsByIds(ids: string[]): Promise<AiPendingAction[]> {
    const valid = ids.filter(validOid).map(oid);
    if (!valid.length) return [];
    const docs = await AiPendingActionModel.find({ _id: { $in: valid } }).lean();
    return docs.map(toPending);
  }

  async findPendingActionsByRunId(runId: string): Promise<AiPendingAction[]> {
    if (!validOid(runId)) return [];
    const docs = await AiPendingActionModel.find({ runId: oid(runId) })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    return docs.map(toPending);
  }

  async claimPendingActionForConfirm(
    id: string,
    actorId: string,
    now: Date,
  ): Promise<AiPendingAction | null> {
    if (!validOid(id) || !validOid(actorId)) return null;
    const doc = await AiPendingActionModel.findOneAndUpdate(
      {
        _id: oid(id),
        status: { $in: ['PENDING', 'UNKNOWN'] },
        expiresAt: { $gt: now },
      },
      {
        $set: {
          status: 'APPROVED',
          decidedById: oid(actorId),
          decidedAt: now,
        },
      },
      { new: true },
    ).lean();
    return doc ? toPending(doc) : null;
  }

  async claimPendingActionForReject(
    id: string,
    actorId: string,
    now: Date,
  ): Promise<AiPendingAction | null> {
    if (!validOid(id) || !validOid(actorId)) return null;
    const doc = await AiPendingActionModel.findOneAndUpdate(
      {
        _id: oid(id),
        status: 'PENDING',
        expiresAt: { $gt: now },
      },
      {
        $set: {
          status: 'REJECTED',
          decidedById: oid(actorId),
          decidedAt: now,
        },
      },
      { new: true },
    ).lean();
    return doc ? toPending(doc) : null;
  }

  async expirePendingActionIfPending(
    id: string,
    actorId: string,
    now: Date,
  ): Promise<AiPendingAction | null> {
    if (!validOid(id) || !validOid(actorId)) return null;
    const doc = await AiPendingActionModel.findOneAndUpdate(
      {
        _id: oid(id),
        status: 'PENDING',
        expiresAt: { $lte: now },
      },
      {
        $set: {
          status: 'EXPIRED',
          decidedById: oid(actorId),
          decidedAt: now,
        },
      },
      { new: true },
    ).lean();
    return doc ? toPending(doc) : null;
  }

  async updatePendingActionStatus(
    id: string,
    patch: { status: AssistantApprovalStatus; decidedById?: string; decidedAt?: Date },
  ): Promise<AiPendingAction | null> {
    if (!validOid(id)) return null;
    const doc = await AiPendingActionModel.findOneAndUpdate(
      { _id: oid(id) },
      {
        $set: {
          status: patch.status,
          ...(patch.decidedById ? { decidedById: oid(patch.decidedById) } : {}),
          ...(patch.decidedAt ? { decidedAt: patch.decidedAt } : {}),
        },
      },
      { new: true },
    ).lean();
    return doc ? toPending(doc) : null;
  }

  async appendAuditLog(entry: Omit<AiAuditLogEntry, 'id' | 'createdAt'>): Promise<AiAuditLogEntry> {
    const doc = await AiAuditLogModel.create({
      userId: oid(entry.userId),
      userRole: entry.userRole,
      runId: oid(entry.runId),
      conversationId: oid(entry.conversationId),
      query: entry.query,
      actions: entry.actions,
      retrievedChunkIds: entry.retrievedChunkIds,
      promptTokens: entry.promptTokens,
      completionTokens: entry.completionTokens,
      latencyMs: entry.latencyMs,
    });
    return {
      ...entry,
      id: doc._id.toHexString(),
      createdAt: doc.createdAt,
    };
  }

  async sumTokensSince(since: Date): Promise<number> {
    const rows = await AiAuditLogModel.aggregate<{ total: number }>([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: null,
          total: { $sum: { $add: ['$promptTokens', '$completionTokens'] } },
        },
      },
    ]);
    return rows[0]?.total ?? 0;
  }
}
