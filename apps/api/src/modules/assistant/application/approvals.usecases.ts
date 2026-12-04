import type {
  AssistantApprovalDecisionResultDto,
  AssistantApprovalStatus,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { WaAgentError } from '@/shared/whatsapp/waAgentClient.js';
import type { AssistantAccessGuardPort } from '../domain/accessGuard.port.js';
import {
  deriveRunStatus,
  type AiActor,
  type AiPendingAction,
  type AiRunAction,
} from '../domain/assistant.entities.js';
import type { AssistantRepositoryPort } from '../domain/assistant.repository.port.js';
import { mapActionItem, mapPendingApproval } from './conversations.usecases.js';
import { isUncertainExternalError, type ToolRegistry } from './services/toolRegistry.js';

async function syncRunStatus(
  repo: AssistantRepositoryPort,
  runId: string,
  now: Date,
): Promise<void> {
  const [run, approvals] = await Promise.all([
    repo.findRunById(runId),
    repo.findPendingActionsByRunId(runId),
  ]);
  if (!run) return;
  const nextStatus = deriveRunStatus(run.actions, approvals);
  await repo.updateRun(runId, {
    status: nextStatus,
    finishedAt: nextStatus === 'AWAITING_APPROVAL' ? null : now,
  });
}

function findRecordedActionsForApproval(
  runActions: readonly AiRunAction[],
  idempotencyKey: string,
): AiRunAction[] {
  return runActions.filter(
    (a) =>
      (a.idempotencyKey === idempotencyKey || a.idempotencyKey.startsWith(`${idempotencyKey}:`)) &&
      a.status !== 'PENDING_APPROVAL',
  );
}

export class ConfirmPendingApprovalUseCase {
  constructor(
    private readonly repo: AssistantRepositoryPort,
    private readonly registry: ToolRegistry,
    private readonly nowFn: () => Date = () => new Date(),
    private readonly accessGuard?: AssistantAccessGuardPort,
  ) {}

  async execute(actor: AiActor, approvalId: string): Promise<AssistantApprovalDecisionResultDto> {
    const startedMs = Date.now();
    const pa = await this.repo.findPendingActionById(approvalId);
    if (!pa) throw AppError.notFound('Approval request not found.');

    const conv = await this.repo.findConversationForUser(pa.conversationId, actor.id);
    if (!conv) throw AppError.notFound('Approval request not found.');

    const liveActor = this.accessGuard
      ? await this.accessGuard.verifyExecutionActor(actor)
      : actor;

    if (pa.status === 'EXECUTED') {
      const run = await this.repo.findRunById(pa.runId);
      const actions = run ? findRecordedActionsForApproval(run.actions, pa.idempotencyKey) : [];
      const existing =
        actions[0] ??
        (await this.repo.findSucceededActionByIdempotencyKey(liveActor.id, pa.idempotencyKey));
      return {
        approval: mapPendingApproval(pa),
        action: existing ? mapActionItem(existing) : null,
        ...(actions.length > 0 ? { actions: actions.map(mapActionItem) } : {}),
        alreadyProcessed: true,
      };
    }

    const now = this.nowFn();
    if (pa.status === 'PENDING' && now.getTime() >= pa.expiresAt.getTime()) {
      await this.repo.expirePendingActionIfPending(pa.id, liveActor.id, now);
      await this.repo.recordRunAction(pa.runId, {
        callId: `approval_${pa.id}`,
        step: 0,
        toolName: pa.toolName,
        riskTier: 'WRITE_APPROVAL',
        status: 'SKIPPED',
        summary: `Expired: ${pa.previewSummary}`,
        errorCode: 'EXPIRED',
        errorMessage: 'Approval request expired after 24 hours.',
        idempotencyKey: pa.idempotencyKey,
      });
      await syncRunStatus(this.repo, pa.runId, now);
      throw AppError.conflict('Approval request expired after 24 hours.');
    }

    if (pa.status !== 'PENDING' && pa.status !== 'UNKNOWN') {
      throw AppError.conflict(
        pa.status === 'APPROVED'
          ? 'Approval request is already in progress.'
          : `Approval request is already ${pa.status.toLowerCase()}.`,
      );
    }

    // Re-verify tool availability, live section permissions, and frozen schema BEFORE atomic claim.
    this.registry.validateApprovedAction(liveActor, pa);

    const claimed = await this.repo.claimPendingActionForConfirm(pa.id, liveActor.id, now);
    if (!claimed) {
      const fresh = await this.repo.findPendingActionById(pa.id);
      if (fresh?.status === 'EXECUTED') {
        const run = await this.repo.findRunById(pa.runId);
        const actions = run ? findRecordedActionsForApproval(run.actions, pa.idempotencyKey) : [];
        const existing =
          actions[0] ??
          (await this.repo.findSucceededActionByIdempotencyKey(liveActor.id, pa.idempotencyKey));
        return {
          approval: mapPendingApproval(fresh),
          action: existing ? mapActionItem(existing) : null,
          ...(actions.length > 0 ? { actions: actions.map(mapActionItem) } : {}),
          alreadyProcessed: true,
        };
      }
      if (fresh?.status === 'PENDING' && now.getTime() >= fresh.expiresAt.getTime()) {
        await this.repo.expirePendingActionIfPending(pa.id, liveActor.id, now);
        await this.repo.recordRunAction(pa.runId, {
          callId: `approval_${pa.id}`,
          step: 0,
          toolName: pa.toolName,
          riskTier: 'WRITE_APPROVAL',
          status: 'SKIPPED',
          summary: `Expired: ${pa.previewSummary}`,
          errorCode: 'EXPIRED',
          errorMessage: 'Approval request expired after 24 hours.',
          idempotencyKey: pa.idempotencyKey,
        });
        await syncRunStatus(this.repo, pa.runId, now);
        throw AppError.conflict('Approval request expired after 24 hours.');
      }
      throw AppError.conflict(
        fresh?.status === 'APPROVED'
          ? 'Approval request is already in progress.'
          : `Approval request is already ${(fresh?.status ?? 'processed').toLowerCase()}.`,
      );
    }

    let outcomePersisted = false;
    try {
      const { primaryAction, actions } = await this.registry.executeApprovedAction(
        liveActor,
        claimed,
      );

      const hasUnknown = actions.some((a) => a.status === 'UNKNOWN');
      const allFailed = actions.length > 0 && actions.every((a) => a.status === 'FAILED');
      const nextApprovalStatus: AssistantApprovalStatus = hasUnknown
        ? 'UNKNOWN'
        : allFailed
          ? 'FAILED'
          : 'EXECUTED';

      const updatedPa =
        (await this.repo.updatePendingActionStatus(pa.id, {
          status: nextApprovalStatus,
          decidedById: liveActor.id,
          decidedAt: now,
        })) ?? { ...claimed, status: nextApprovalStatus };

      await syncRunStatus(this.repo, pa.runId, now);
      outcomePersisted = true;

      const succeeded = actions.filter((a) => a.status === 'SUCCEEDED');
      const failures = actions.filter((a) => a.status !== 'SUCCEEDED');
      const citations = [
        ...new Map(
          actions
            .flatMap((a) => (a.targetRef ? [a.targetRef] : []))
            .map((r) => [`${r.kind}:${r.id}:${r.subId ?? ''}`, r]),
        ).values(),
      ];

      await this.repo.appendMessage({
        conversationId: conv.id,
        runId: pa.runId,
        role: 'assistant',
        content:
          nextApprovalStatus === 'UNKNOWN'
            ? `Outcome uncertain: ${primaryAction.summary}`
            : nextApprovalStatus === 'FAILED'
              ? `Action failed: ${primaryAction.summary}`
              : `Confirmed and executed: ${primaryAction.summary}`,
        citations,
        actionsTaken: succeeded,
        partialFailures: failures,
        pendingApprovalIds: [],
      });

      await this.repo.appendAuditLog({
        userId: liveActor.id,
        userRole: liveActor.role,
        runId: pa.runId,
        conversationId: conv.id,
        query: `[APPROVAL_CONFIRM:${pa.id}] ${pa.previewSummary}`,
        actions,
        retrievedChunkIds: [],
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: Date.now() - startedMs,
      });

      return {
        approval: mapPendingApproval(updatedPa),
        action: mapActionItem(primaryAction),
        actions: actions.map(mapActionItem),
        alreadyProcessed: false,
      };
    } catch (err) {
      if (outcomePersisted) {
        // The action and approval outcome are already durably recorded; do NOT clobber status to FAILED.
        throw err;
      }

      const runAfterAttempt = await this.repo.findRunById(pa.runId);
      const recordedSubActions = runAfterAttempt
        ? findRecordedActionsForApproval(runAfterAttempt.actions, pa.idempotencyKey)
        : [];
      const hadAnySucceededOrUnknown = recordedSubActions.some(
        (a) => a.status === 'SUCCEEDED' || a.status === 'UNKNOWN',
      );
      const uncertain = isUncertainExternalError(err) || hadAnySucceededOrUnknown;
      const appErr = err instanceof AppError ? err : AppError.internal('INTERNAL', undefined, err);
      const errorCode = err instanceof WaAgentError && err.waCode ? err.waCode : appErr.code;

      if (recordedSubActions.length === 0) {
        await this.repo.recordRunAction(pa.runId, {
          callId: `approval_${pa.id}`,
          step: 0,
          toolName: pa.toolName,
          riskTier: 'WRITE_APPROVAL',
          status: uncertain ? 'UNKNOWN' : 'FAILED',
          summary: uncertain
            ? `${pa.toolName} outcome unknown: ${appErr.message}`
            : `${pa.toolName} failed: ${appErr.message}`,
          errorCode,
          errorMessage: appErr.message,
          idempotencyKey: pa.idempotencyKey,
        });
      }

      const fallbackStatus: AssistantApprovalStatus = isUncertainExternalError(err)
        ? 'UNKNOWN'
        : hadAnySucceededOrUnknown
          ? recordedSubActions.some((a) => a.status === 'UNKNOWN')
            ? 'UNKNOWN'
            : 'EXECUTED'
          : 'FAILED';

      await this.repo.updatePendingActionStatus(pa.id, {
        status: fallbackStatus,
        decidedById: liveActor.id,
        decidedAt: now,
      });
      await syncRunStatus(this.repo, pa.runId, now);
      throw err;
    }
  }
}

export class RejectPendingApprovalUseCase {
  constructor(
    private readonly repo: AssistantRepositoryPort,
    private readonly nowFn: () => Date = () => new Date(),
    private readonly accessGuard?: AssistantAccessGuardPort,
  ) {}

  async execute(actor: AiActor, approvalId: string): Promise<AssistantApprovalDecisionResultDto> {
    const pa = await this.repo.findPendingActionById(approvalId);
    if (!pa) throw AppError.notFound('Approval request not found.');

    const conv = await this.repo.findConversationForUser(pa.conversationId, actor.id);
    if (!conv) throw AppError.notFound('Approval request not found.');

    const liveActor = this.accessGuard
      ? await this.accessGuard.verifyAccountActor(actor)
      : actor;

    if (pa.status === 'REJECTED') {
      return {
        approval: mapPendingApproval(pa),
        action: null,
        alreadyProcessed: true,
      };
    }

    const now = this.nowFn();
    if (pa.status === 'PENDING' && now.getTime() >= pa.expiresAt.getTime()) {
      await this.repo.expirePendingActionIfPending(pa.id, liveActor.id, now);
      await this.repo.recordRunAction(pa.runId, {
        callId: `approval_${pa.id}`,
        step: 0,
        toolName: pa.toolName,
        riskTier: 'WRITE_APPROVAL',
        status: 'SKIPPED',
        summary: `Expired: ${pa.previewSummary}`,
        errorCode: 'EXPIRED',
        errorMessage: 'Approval request expired after 24 hours.',
        idempotencyKey: pa.idempotencyKey,
      });
      await syncRunStatus(this.repo, pa.runId, now);
      throw AppError.conflict('Approval request expired after 24 hours.');
    }

    if (pa.status !== 'PENDING') {
      throw AppError.conflict(
        pa.status === 'APPROVED'
          ? 'Approval request is already in progress.'
          : `Approval request is already ${pa.status.toLowerCase()}.`,
      );
    }

    const claimed = await this.repo.claimPendingActionForReject(pa.id, liveActor.id, now);
    if (!claimed) {
      const fresh = await this.repo.findPendingActionById(pa.id);
      if (fresh?.status === 'REJECTED') {
        return {
          approval: mapPendingApproval(fresh),
          action: null,
          alreadyProcessed: true,
        };
      }
      if (fresh?.status === 'PENDING' && now.getTime() >= fresh.expiresAt.getTime()) {
        await this.repo.expirePendingActionIfPending(pa.id, liveActor.id, now);
        await syncRunStatus(this.repo, pa.runId, now);
        throw AppError.conflict('Approval request expired after 24 hours.');
      }
      throw AppError.conflict(
        fresh?.status === 'APPROVED'
          ? 'Approval request is already in progress.'
          : `Approval request is already ${(fresh?.status ?? 'processed').toLowerCase()}.`,
      );
    }

    const skippedAction: AiRunAction = {
      callId: `approval_${pa.id}`,
      step: 0,
      toolName: pa.toolName,
      riskTier: 'WRITE_APPROVAL',
      status: 'SKIPPED',
      summary: `Rejected: ${pa.previewSummary}`,
      idempotencyKey: pa.idempotencyKey,
    };
    await this.repo.recordRunAction(pa.runId, skippedAction);
    await syncRunStatus(this.repo, pa.runId, now);

    await this.repo.appendAuditLog({
      userId: liveActor.id,
      userRole: liveActor.role,
      runId: pa.runId,
      conversationId: conv.id,
      query: `[APPROVAL_REJECT:${pa.id}] ${pa.previewSummary}`,
      actions: [skippedAction],
      retrievedChunkIds: [],
      promptTokens: 0,
      completionTokens: 0,
      latencyMs: 0,
    });

    return {
      approval: mapPendingApproval(claimed),
      action: null,
      alreadyProcessed: false,
    };
  }
}
