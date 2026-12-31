import { can, hidesMoney } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import { WaAgentError } from '@/shared/whatsapp/waAgentClient.js';
import type { AssistantAccessGuardPort } from '../../domain/accessGuard.port.js';
import type { AiActor, AiPendingAction, AiRunAction } from '../../domain/assistant.entities.js';
import type { AssistantRepositoryPort } from '../../domain/assistant.repository.port.js';
import type { LlmToolCall, LlmToolDefinition } from '../../domain/llm.port.js';
import type {
  ApprovedActionExecutionResult,
  RegisteredTool,
  ToolCallExecutionOutput,
  ToolExecutionContext,
  ToolExecutorPort,
  ToolSuccessOutput,
} from '../../domain/tool.types.js';

const APPROVAL_TTL_MS = 24 * 3600_000;

const MONEY_FIELD_NAMES = new Set([
  'value',
  'orderValue',
  'quotedAmount',
  'unitPrice',
  'lineTotal',
  'discount',
  'total',
  'subtotal',
  'taxTotal',
  'grandTotal',
  'paidAmount',
  'balanceAmount',
  'paymentStatus',
  'salary',
  'ctc',
  'grossPay',
  'netPay',
]);

export function stripMoneyFields(input: unknown): unknown {
  if (Array.isArray(input)) {
    return input.map(stripMoneyFields);
  }
  if (input && typeof input === 'object' && !(input instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (MONEY_FIELD_NAMES.has(k)) continue;
      out[k] = stripMoneyFields(v);
    }
    return out;
  }
  return input;
}

export function isUncertainExternalError(err: unknown): boolean {
  if (err instanceof WaAgentError && err.uncertain) return true;
  if (err instanceof AppError && err.uncertainOutcome) return true;
  return false;
}

function toRunActionFromOutput(
  meta: {
    callId: string;
    step: number;
    toolName: string;
    riskTier: AiRunAction['riskTier'];
    idempotencyKey: string;
  },
  result: ToolSuccessOutput,
): AiRunAction {
  const status = result.status ?? 'SUCCEEDED';
  return {
    callId: meta.callId,
    step: meta.step,
    toolName: meta.toolName,
    riskTier: meta.riskTier,
    status,
    summary: result.summary,
    ...(result.targetRef ? { targetRef: result.targetRef } : {}),
    ...(result.verifiedRefs?.length ? { verifiedRefs: result.verifiedRefs } : {}),
    ...(result.beforeSummary ? { beforeSummary: result.beforeSummary } : {}),
    ...(result.afterSummary ? { afterSummary: result.afterSummary } : {}),
    ...(result.errorCode ? { errorCode: result.errorCode } : {}),
    ...(result.errorMessage ? { errorMessage: result.errorMessage } : {}),
    idempotencyKey: meta.idempotencyKey,
  };
}

function toErrorAction(
  meta: {
    callId: string;
    step: number;
    toolName: string;
    riskTier: AiRunAction['riskTier'];
    idempotencyKey: string;
  },
  err: unknown,
): { action: AiRunAction; code: string; message: string; uncertain: boolean } {
  const uncertain = isUncertainExternalError(err);
  const appErr = err instanceof AppError ? err : AppError.internal('INTERNAL', undefined, err);
  const errorCode =
    err instanceof WaAgentError && err.waCode ? err.waCode : appErr.code;
  const action: AiRunAction = {
    callId: meta.callId,
    step: meta.step,
    toolName: meta.toolName,
    riskTier: meta.riskTier,
    status: uncertain ? 'UNKNOWN' : 'FAILED',
    summary: uncertain
      ? `${meta.toolName} outcome unknown: ${appErr.message}`
      : `${meta.toolName} failed: ${appErr.message}`,
    errorCode,
    errorMessage: appErr.message,
    idempotencyKey: meta.idempotencyKey,
  };
  return { action, code: errorCode, message: appErr.message, uncertain };
}

export class ToolRegistry implements ToolExecutorPort {
  private readonly tools = new Map<string, RegisteredTool<unknown>>();

  constructor(
    private readonly repo: AssistantRepositoryPort,
    private readonly nowFn: () => Date = () => new Date(),
    private readonly accessGuard?: AssistantAccessGuardPort,
  ) {}

  register<TArgs>(tool: RegisteredTool<TArgs>): void {
    this.tools.set(tool.name, tool as RegisteredTool<unknown>);
  }

  getTool(name: string): RegisteredTool<unknown> | undefined {
    return this.tools.get(name);
  }

  isPermitted(
    actor: AiActor,
    tool: RegisteredTool<unknown>,
    opts?: { channel?: 'ui' | 'whatsapp' },
  ): boolean {
    if (actor.role === 'CUSTOMER' || ((actor.role === 'MEASUREMENT' || actor.role === 'DESIGNER') && tool.section === 'leads')) return false;
    if (tool.section !== null && !can(actor.role, tool.section, tool.requiredLevel)) return false;
    if (tool.actorGuard && !tool.actorGuard(actor, opts)) return false;
    return true;
  }

  listToolsForActor(
    actor: AiActor,
    opts?: { channel?: 'ui' | 'whatsapp' },
  ): LlmToolDefinition[] {
    const allowed: LlmToolDefinition[] = [];
    for (const tool of this.tools.values()) {
      if (!this.isPermitted(actor, tool, opts)) continue;
      allowed.push({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      });
    }
    return allowed;
  }

  async executeCall(
    ctx: ToolExecutionContext,
    call: LlmToolCall,
  ): Promise<ToolCallExecutionOutput> {
    let liveActor = ctx.actor;
    if (this.accessGuard) {
      try {
        liveActor = await this.accessGuard.verifyExecutionActor(ctx.actor);
      } catch (err) {
        const appErr =
          err instanceof AppError ? err : AppError.internal('INTERNAL', undefined, err);
        const action: AiRunAction = {
          callId: call.id,
          step: ctx.step,
          toolName: call.name,
          riskTier: 'READ',
          status: 'FAILED',
          summary: appErr.message,
          errorCode: appErr.code,
          errorMessage: appErr.message,
          idempotencyKey: ctx.idempotencyKey,
        };
        await this.repo.recordRunAction(ctx.runId, action);
        return {
          action,
          llmPayload: { ok: false, code: appErr.code, message: appErr.message },
        };
      }
    }

    const liveCtx: ToolExecutionContext = {
      ...ctx,
      actor: liveActor,
      recordSubAction: async (subAction) => {
        await this.repo.recordRunAction(ctx.runId, subAction);
      },
    };

    const tool = this.tools.get(call.name);
    if (!tool || !this.isPermitted(liveActor, tool, ctx.channel ? { channel: ctx.channel } : undefined)) {
      const action: AiRunAction = {
        callId: call.id,
        step: ctx.step,
        toolName: call.name,
        riskTier: 'READ',
        status: 'FAILED',
        summary: `Tool ${call.name} is not available.`,
        errorCode: 'NOT_FOUND',
        errorMessage: 'Not found.',
        idempotencyKey: ctx.idempotencyKey,
      };
      await this.repo.recordRunAction(ctx.runId, action);
      return {
        action,
        llmPayload: { ok: false, code: 'NOT_FOUND', message: 'Not found.' },
      };
    }

    let rawJson: unknown;
    try {
      rawJson = call.rawArguments ? JSON.parse(call.rawArguments) : {};
    } catch {
      const action: AiRunAction = {
        callId: call.id,
        step: ctx.step,
        toolName: tool.name,
        riskTier: 'READ',
        status: 'FAILED',
        summary: `Invalid JSON arguments for ${tool.name}.`,
        errorCode: 'VALIDATION_FAILED',
        errorMessage: 'Malformed JSON arguments.',
        idempotencyKey: ctx.idempotencyKey,
      };
      await this.repo.recordRunAction(ctx.runId, action);
      return {
        action,
        llmPayload: { ok: false, code: 'VALIDATION_FAILED', message: 'Malformed JSON arguments.' },
      };
    }

    const parsed = tool.schema.safeParse(rawJson);
    if (!parsed.success) {
      const msg = parsed.error.issues
        .map((i) => `${i.path.join('.') || 'args'}: ${i.message}`)
        .join('; ');
      const action: AiRunAction = {
        callId: call.id,
        step: ctx.step,
        toolName: tool.name,
        riskTier: 'READ',
        status: 'FAILED',
        summary: `Invalid arguments for ${tool.name}.`,
        errorCode: 'VALIDATION_FAILED',
        errorMessage: msg,
        idempotencyKey: ctx.idempotencyKey,
      };
      await this.repo.recordRunAction(ctx.runId, action);
      return {
        action,
        llmPayload: { ok: false, code: 'VALIDATION_FAILED', message: msg },
      };
    }

    const resolvedTier =
      typeof tool.riskTier === 'function'
        ? await tool.riskTier(parsed.data, liveCtx)
        : tool.riskTier;

    if (resolvedTier !== 'READ') {
      const prior = await this.repo.findActionByIdempotencyKey(liveActor.id, ctx.idempotencyKey);
      if (prior?.status === 'SUCCEEDED') {
        const deduped: AiRunAction = { ...prior, callId: call.id, step: ctx.step };
        await this.repo.recordRunAction(ctx.runId, deduped);
        return {
          action: deduped,
          llmPayload: { ok: true, deduplicated: true, summary: prior.summary },
        };
      }
      if (prior?.status === 'UNKNOWN') {
        if (tool.reconcile) {
          const reconciledOut = await tool.reconcile(parsed.data, liveCtx, prior);
          const reconciledAction = toRunActionFromOutput(
            {
              callId: call.id,
              step: ctx.step,
              toolName: tool.name,
              riskTier: resolvedTier,
              idempotencyKey: ctx.idempotencyKey,
            },
            reconciledOut,
          );
          await this.repo.recordRunAction(ctx.runId, reconciledAction);
          return {
            action: reconciledAction,
            llmPayload:
              reconciledAction.status === 'SUCCEEDED'
                ? { ok: true, reconciled: true, data: reconciledOut.data }
                : {
                    ok: false,
                    reconciled: reconciledAction.status !== 'UNKNOWN',
                    status: reconciledAction.status,
                    code: reconciledAction.errorCode ?? 'UNKNOWN_OUTCOME',
                    message: reconciledAction.errorMessage ?? reconciledAction.summary,
                  },
          };
        }
        const preserved: AiRunAction = { ...prior, callId: call.id, step: ctx.step };
        await this.repo.recordRunAction(ctx.runId, preserved);
        return {
          action: preserved,
          llmPayload: {
            ok: false,
            status: 'UNKNOWN',
            code: prior.errorCode ?? 'UNKNOWN_OUTCOME',
            message:
              prior.errorMessage ??
              'Prior external action outcome is unknown; reconcile before retrying.',
          },
        };
      }
    }

    if (resolvedTier === 'WRITE_APPROVAL') {
      const previewSummary = tool.preview
        ? await tool.preview(parsed.data)
        : `${tool.name} (${tool.section ?? 'general'})`;
      const frozenArgs = structuredClone(parsed.data) as Record<string, unknown>;
      const pendingApproval = await this.repo.createPendingAction({
        runId: ctx.runId,
        conversationId: ctx.conversationId,
        requestedById: liveActor.id,
        toolName: tool.name,
        section: tool.section ?? 'settings',
        frozenArgs,
        previewSummary,
        idempotencyKey: ctx.idempotencyKey,
        expiresAt: new Date(this.nowFn().getTime() + APPROVAL_TTL_MS),
      });

      const action: AiRunAction = {
        callId: call.id,
        step: ctx.step,
        toolName: tool.name,
        riskTier: 'WRITE_APPROVAL',
        status: 'PENDING_APPROVAL',
        summary: `Awaiting confirmation: ${previewSummary}`,
        idempotencyKey: ctx.idempotencyKey,
      };
      await this.repo.recordRunAction(ctx.runId, action);

      return {
        action,
        pendingApproval,
        llmPayload: {
          ok: true,
          pendingApproval: true,
          approvalId: pendingApproval.id,
          previewSummary,
        },
      };
    }

    try {
      const result = await tool.execute(parsed.data, liveCtx);
      const safeData = hidesMoney(liveActor.role) ? stripMoneyFields(result.data) : result.data;
      const action = toRunActionFromOutput(
        {
          callId: call.id,
          step: ctx.step,
          toolName: tool.name,
          riskTier: resolvedTier,
          idempotencyKey: ctx.idempotencyKey,
        },
        result,
      );

      if (result.subActions && result.subActions.length > 0) {
        for (const sub of result.subActions) {
          await this.repo.recordRunAction(ctx.runId, sub);
        }
      } else {
        await this.repo.recordRunAction(ctx.runId, action);
      }

      const ok = action.status === 'SUCCEEDED';
      return {
        action,
        ...(result.subActions?.length ? { subActions: result.subActions } : {}),
        ...(result.formRequest ? { formRequest: result.formRequest } : {}),
        llmPayload: ok
          ? { ok: true, data: safeData }
          : {
              ok: false,
              status: action.status,
              code: action.errorCode ?? 'ACTION_FAILED',
              message: action.errorMessage ?? action.summary,
              data: safeData,
            },
        ...(result.retrievedChunkIds ? { retrievedChunkIds: result.retrievedChunkIds } : {}),
      };
    } catch (err) {
      const { action, code, message, uncertain } = toErrorAction(
        {
          callId: call.id,
          step: ctx.step,
          toolName: tool.name,
          riskTier: resolvedTier,
          idempotencyKey: ctx.idempotencyKey,
        },
        err,
      );
      await this.repo.recordRunAction(ctx.runId, action);
      return {
        action,
        llmPayload: {
          ok: false,
          ...(uncertain ? { status: 'UNKNOWN' } : {}),
          code,
          message,
        },
      };
    }
  }

  validateApprovedAction(actor: AiActor, pa: AiPendingAction): {
    tool: RegisteredTool<unknown>;
    parsedArgs: unknown;
  } {
    const tool = this.tools.get(pa.toolName);
    if (!tool) {
      throw AppError.notFound(`Tool ${pa.toolName} is no longer registered.`);
    }
    if (!this.isPermitted(actor, tool)) {
      throw AppError.forbidden('You no longer have permission to execute this action.');
    }
    const parsed = tool.schema.safeParse(pa.frozenArgs);
    if (!parsed.success) {
      throw AppError.badRequest('Frozen approval arguments failed schema validation.');
    }
    return { tool, parsedArgs: parsed.data };
  }

  async executeApprovedAction(
    actor: AiActor,
    pa: AiPendingAction,
  ): Promise<ApprovedActionExecutionResult> {
    const { tool, parsedArgs } = this.validateApprovedAction(actor, pa);

    const execCtx: ToolExecutionContext = {
      actor,
      runId: pa.runId,
      conversationId: pa.conversationId,
      step: 0,
      callIndex: 0,
      idempotencyKey: pa.idempotencyKey,
      recordSubAction: async (subAction) => {
        await this.repo.recordRunAction(pa.runId, subAction);
      },
    };

    const prior = await this.repo.findActionByIdempotencyKey(actor.id, pa.idempotencyKey);
    if (prior?.status === 'SUCCEEDED') {
      return { primaryAction: prior, actions: [prior] };
    }
    if (prior?.status === 'UNKNOWN') {
      if (tool.reconcile) {
        const reconciledOut = await tool.reconcile(parsedArgs, execCtx, prior);
        const reconciledAction = toRunActionFromOutput(
          {
            callId: `approval_${pa.id}`,
            step: 0,
            toolName: tool.name,
            riskTier: 'WRITE_APPROVAL',
            idempotencyKey: pa.idempotencyKey,
          },
          reconciledOut,
        );
        await this.repo.recordRunAction(pa.runId, reconciledAction);
        return { primaryAction: reconciledAction, actions: [reconciledAction] };
      }
      return { primaryAction: prior, actions: [prior] };
    }

    const result = await tool.execute(parsedArgs, execCtx);
    const primaryAction = toRunActionFromOutput(
      {
        callId: `approval_${pa.id}`,
        step: 0,
        toolName: tool.name,
        riskTier: 'WRITE_APPROVAL',
        idempotencyKey: pa.idempotencyKey,
      },
      result,
    );

    if (result.subActions && result.subActions.length > 0) {
      for (const sub of result.subActions) {
        await this.repo.recordRunAction(pa.runId, sub);
      }
      // Remove the parent PENDING_APPROVAL placeholder now that per-item subActions are persisted.
      const run = await this.repo.findRunById(pa.runId);
      if (run) {
        const cleaned = run.actions.filter(
          (a) => !(a.idempotencyKey === pa.idempotencyKey && a.status === 'PENDING_APPROVAL'),
        );
        if (cleaned.length !== run.actions.length) {
          await this.repo.updateRun(pa.runId, { actions: cleaned });
        }
      }
      return { primaryAction, actions: result.subActions };
    }

    await this.repo.recordRunAction(pa.runId, primaryAction);
    return { primaryAction, actions: [primaryAction] };
  }
}
