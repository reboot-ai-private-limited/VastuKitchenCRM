import type {
  AccessLevel,
  AssistantActionStatus,
  AssistantCitationDto,
  AssistantRiskTier,
  Section,
} from '@vastu/contracts';
import type { z } from 'zod';
import type { AiActor, AiPendingAction, AiRunAction } from './assistant.entities.js';
import type { LlmToolCall, LlmToolDefinition } from './llm.port.js';

export interface ToolExecutionContext {
  actor: AiActor;
  runId: string;
  conversationId: string;
  step: number;
  callIndex: number;
  idempotencyKey: string;
  turnToolCalls?: readonly LlmToolCall[];
  priorRunActions?: readonly AiRunAction[];
  recordSubAction?: (subAction: AiRunAction) => Promise<void>;
}

export interface ToolSuccessOutput {
  status?: Extract<AssistantActionStatus, 'SUCCEEDED' | 'FAILED' | 'UNKNOWN'>;
  summary: string;
  data: unknown;
  targetRef?: AssistantCitationDto;
  verifiedRefs?: AssistantCitationDto[];
  beforeSummary?: string;
  afterSummary?: string;
  errorCode?: string;
  errorMessage?: string;
  retrievedChunkIds?: string[];
  subActions?: AiRunAction[];
}

export interface RegisteredTool<TArgs = unknown> {
  name: string;
  description: string;
  /** Section required in the permission matrix, or `null` for cross-section tools that enforce record ACLs internally. */
  section: Section | null;
  requiredLevel: Extract<AccessLevel, 'VIEW' | 'EDIT'>;
  riskTier:
    | AssistantRiskTier
    | ((args: TArgs, ctx: ToolExecutionContext) => Promise<AssistantRiskTier> | AssistantRiskTier);
  actorGuard?: (actor: AiActor) => boolean;
  parameters: Record<string, unknown>;
  schema: z.ZodType<TArgs, z.ZodTypeDef, unknown>;
  preview?: (args: TArgs) => string | Promise<string>;
  reconcile?: (
    args: TArgs,
    ctx: ToolExecutionContext,
    priorAction: AiRunAction,
  ) => Promise<ToolSuccessOutput>;
  execute(args: TArgs, ctx: ToolExecutionContext): Promise<ToolSuccessOutput>;
}

export interface ToolCallExecutionOutput {
  action: AiRunAction;
  subActions?: AiRunAction[];
  pendingApproval?: AiPendingAction;
  llmPayload: Record<string, unknown>;
  retrievedChunkIds?: string[];
}

export interface ApprovedActionExecutionResult {
  primaryAction: AiRunAction;
  actions: AiRunAction[];
}

export interface ToolExecutorPort {
  listToolsForActor(actor: AiActor): LlmToolDefinition[];
  executeCall(ctx: ToolExecutionContext, call: LlmToolCall): Promise<ToolCallExecutionOutput>;
}
