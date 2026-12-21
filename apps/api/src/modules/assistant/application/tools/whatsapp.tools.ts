import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { SendWhatsappMessageResultDto } from '@vastu/contracts';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { WhatsappContract } from '@/modules/whatsapp/whatsapp.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import { WaAgentError } from '@/shared/whatsapp/waAgentClient.js';
import type { AiRunAction } from '../../domain/assistant.entities.js';
import type { ToolExecutionContext, ToolSuccessOutput } from '../../domain/tool.types.js';
import { isUncertainExternalError, type ToolRegistry } from '../services/toolRegistry.js';

export function toClientRequestId(idempotencyKey: string, suffix = ''): string {
  const full = `ai_${idempotencyKey}${suffix ? `_${suffix}` : ''}`;
  if (full.length >= 8 && full.length <= 120) return full;
  if (full.length < 8) return full.padEnd(8, '0');
  const digest = createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 48);
  return `ai_${digest}${suffix ? `_${suffix}` : ''}`.slice(0, 128);
}

const WHATSAPP_OUTBOUND_TOOLS = new Set([
  'whatsapp_send_reply',
  'whatsapp_send_template',
  'whatsapp_send_batch',
]);

function extractRecipientKeysFromRawCall(toolName: string, rawArguments: string): string[] {
  if (!WHATSAPP_OUTBOUND_TOOLS.has(toolName)) return [];
  try {
    const parsed = JSON.parse(rawArguments || '{}') as Record<string, unknown>;
    if (toolName === 'whatsapp_send_batch' && Array.isArray(parsed['items'])) {
      return (parsed['items'] as Array<Record<string, unknown>>).map((it, idx) => {
        if (typeof it['conversationId'] === 'string' && it['conversationId']) {
          return `conv:${it['conversationId']}`;
        }
        if (typeof it['phone'] === 'string' && it['phone']) {
          return `phone:${it['phone'].trim()}`;
        }
        return `item:${idx}`;
      });
    }
    if (typeof parsed['conversationId'] === 'string' && parsed['conversationId']) {
      return [`conv:${parsed['conversationId']}`];
    }
    if (typeof parsed['phone'] === 'string' && parsed['phone']) {
      return [`phone:${parsed['phone'].trim()}`];
    }
  } catch {
    return [];
  }
  return [];
}

function hasMultipleOutboundWhatsappRecipients(
  currentRecipientKey: string,
  ctx: ToolExecutionContext,
): boolean {
  const recipients = new Set<string>([currentRecipientKey]);

  for (const tc of ctx.turnToolCalls ?? []) {
    for (const key of extractRecipientKeysFromRawCall(tc.name, tc.rawArguments)) {
      recipients.add(key);
    }
  }

  for (const act of ctx.priorRunActions ?? []) {
    if (!WHATSAPP_OUTBOUND_TOOLS.has(act.toolName)) continue;
    if (act.targetRef?.kind === 'WHATSAPP') {
      recipients.add(`conv:${act.targetRef.id}`);
    }
  }

  return recipients.size > 1;
}

function mapSendResultToToolOutput(
  res: SendWhatsappMessageResultDto,
  conversationId: string,
  label: string,
  actionDesc: string,
): ToolSuccessOutput {
  const targetRef = { kind: 'WHATSAPP' as const, id: conversationId, label };
  if (res.outcome === 'accepted' || res.outcome === 'deduplicated') {
    return {
      status: 'SUCCEEDED',
      summary: `${actionDesc} (${res.outcome})`,
      data: res,
      targetRef,
    };
  }
  if (res.outcome === 'uncertain') {
    return {
      status: 'UNKNOWN',
      summary: `${actionDesc} outcome unknown — verify before resending`,
      data: res,
      targetRef,
      errorCode: res.errorCode ?? 'PROVIDER_TIMEOUT',
      errorMessage:
        res.errorMessage ??
        'Delivery could not be confirmed due to a provider timeout. Verify status before resending.',
    };
  }
  return {
    status: 'FAILED',
    summary: `${actionDesc} failed: ${res.errorMessage ?? res.errorCode ?? 'send failed'}`,
    data: res,
    targetRef,
    errorCode: res.errorCode ?? 'SEND_FAILED',
    errorMessage: res.errorMessage ?? 'WhatsApp message failed to send.',
  };
}

const batchItemSchema = z
  .object({
    kind: z.enum(['REPLY', 'TEMPLATE']).default('REPLY'),
    conversationId: z.string().min(1).optional(),
    phone: z.string().trim().min(6).max(20).optional(),
    name: z.string().trim().max(120).optional(),
    text: z.string().trim().min(1).max(4096).optional(),
    templateId: z.string().trim().min(1).optional(),
    variables: z.record(z.string(), z.string().max(1024)).default({}),
    headerMediaLink: z
      .string()
      .trim()
      .url()
      .refine((v) => v.startsWith('https://'), 'Must be https://')
      .optional(),
  })
  .strict()
  .superRefine((val, zCtx) => {
    if (val.kind === 'REPLY') {
      if (!val.conversationId) {
        zCtx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['conversationId'],
          message: 'conversationId is required for REPLY',
        });
      }
      if (!val.text) {
        zCtx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['text'],
          message: 'text is required for REPLY',
        });
      }
    } else {
      if (!val.templateId) {
        zCtx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['templateId'],
          message: 'templateId is required for TEMPLATE',
        });
      }
      if (!val.conversationId && !val.phone) {
        zCtx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['conversationId'],
          message: 'Provide conversationId or phone for TEMPLATE',
        });
      }
    }
  });

type BatchItemInput = z.infer<typeof batchItemSchema>;

function previewBatchItem(item: BatchItemInput, index: number): string {
  const target = item.conversationId ?? item.phone ?? 'customer';
  if (item.kind === 'REPLY') {
    return `${index + 1}. Reply to ${target}: "${item.text ?? ''}"`;
  }
  return `${index + 1}. Template ${item.templateId ?? ''} to ${target}`;
}

export function registerWhatsappTools(
  registry: ToolRegistry,
  deps: { whatsapp: WhatsappContract; settings: SettingsPublicContract },
): void {
  registry.register({
    name: 'whatsapp_list_conversations',
    description:
      'List authorized WhatsApp inbox threads with optional filters (status, search, waitingOnly where last message is INBOUND, unmatchedOnly, sinceIso timestamp).',
    section: 'whatsapp',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['OPEN', 'RESOLVED', 'ALL'] },
        search: { type: 'string' },
        waitingOnly: {
          type: 'boolean',
          description: 'When true, returns only threads where the customer sent the last message.',
        },
        unmatchedOnly: {
          type: 'boolean',
          description: 'When true, returns only threads not matched to a CRM lead.',
        },
        sinceIso: {
          type: 'string',
          description: 'Optional ISO-8601 timestamp lower bound on lastMessageAt.',
        },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        status: z.enum(['OPEN', 'RESOLVED', 'ALL']).default('OPEN'),
        search: z.string().trim().max(120).optional(),
        waitingOnly: z.boolean().optional(),
        unmatchedOnly: z.boolean().optional(),
        sinceIso: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const res = await deps.whatsapp.listConversations(ctx.actor, {
        page: 1,
        pageSize: args.limit ?? 50,
        status: args.status,
        view: 'all',
        ...(args.search ? { search: args.search } : {}),
      });

      const sinceMs = args.sinceIso ? Date.parse(args.sinceIso) : NaN;
      const filtered = res.items.filter((c) => {
        if (args.waitingOnly && c.lastMessageDirection !== 'INBOUND') return false;
        if (args.unmatchedOnly && c.contactMatchStatus !== 'UNMATCHED') return false;
        if (Number.isFinite(sinceMs)) {
          const atMs = c.lastMessageAt ? Date.parse(c.lastMessageAt) : 0;
          if (atMs < sinceMs) return false;
        }
        return true;
      });

      return {
        summary: `Listed ${filtered.length} WhatsApp conversation(s)`,
        data: { items: filtered, total: filtered.length },
        verifiedRefs: filtered.map((c) => ({
          kind: 'WHATSAPP' as const,
          id: c.id,
          label: c.customerName ?? c.customerPhone ?? c.customerAddress,
        })),
      };
    },
  });

  registry.register({
    name: 'whatsapp_get_messages',
    description: 'Read message history for an authorized WhatsApp conversation.',
    section: 'whatsapp',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        conversationId: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['conversationId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        conversationId: z.string().min(1),
        limit: z.number().int().min(1).max(100).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const res = await deps.whatsapp.getMessages(ctx.actor, args.conversationId, {
        page: 1,
        pageSize: args.limit ?? 30,
      });
      return {
        summary: `Read ${res.items.length} message(s) in WhatsApp thread ${args.conversationId}`,
        data: res,
        targetRef: { kind: 'WHATSAPP', id: args.conversationId, label: 'WhatsApp chat' },
        verifiedRefs: res.items.map((m) => ({
          kind: 'WHATSAPP' as const,
          id: args.conversationId,
          subId: m.id,
          label: `WhatsApp message ${m.id}`,
        })),
      };
    },
  });

  registry.register({
    name: 'whatsapp_find_by_phone',
    description: 'Find an authorized WhatsApp conversation by phone number.',
    section: 'whatsapp',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: { phone: { type: 'string' } },
      required: ['phone'],
      additionalProperties: false,
    },
    schema: z.object({ phone: z.string().trim().min(6).max(20) }).strict(),
    execute: async (args, ctx) => {
      const conv = await deps.whatsapp.findByPhone(ctx.actor, args.phone);
      return {
        summary: conv
          ? `Matched WhatsApp chat for ${args.phone}`
          : `No WhatsApp chat found for ${args.phone}`,
        data: conv,
        ...(conv
          ? {
              targetRef: {
                kind: 'WHATSAPP' as const,
                id: conv.id,
                label: conv.customerName ?? args.phone,
              },
            }
          : {}),
      };
    },
  });

  registry.register({
    name: 'whatsapp_list_templates',
    description: 'List approved WhatsApp templates that can be sent outside the 24-hour customer window.',
    section: 'whatsapp',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}).strict(),
    execute: async () => {
      const templates = await deps.whatsapp.listTemplates();
      return {
        summary: `Loaded ${templates.length} approved WhatsApp template(s)`,
        data: templates,
      };
    },
  });

  registry.register({
    name: 'whatsapp_resolve_conversation',
    description: 'Mark a WhatsApp conversation as resolved or reopen it.',
    section: 'whatsapp',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        conversationId: { type: 'string' },
        resolved: { type: 'boolean' },
      },
      required: ['conversationId', 'resolved'],
      additionalProperties: false,
    },
    schema: z
      .object({
        conversationId: z.string().min(1),
        resolved: z.boolean(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const res = await deps.whatsapp.resolveConversation(
        ctx.actor,
        args.conversationId,
        args.resolved,
      );
      return {
        summary: `${args.resolved ? 'Resolved' : 'Reopened'} WhatsApp chat ${args.conversationId}`,
        data: res,
        targetRef: { kind: 'WHATSAPP', id: args.conversationId, label: 'WhatsApp chat' },
      };
    },
  });

  const executeSingleReply = async (
    args: { conversationId: string; text: string },
    ctx: ToolExecutionContext,
  ): Promise<ToolSuccessOutput> => {
    const res = await deps.whatsapp.sendReply(ctx.actor, args.conversationId, {
      text: args.text,
      clientRequestId: toClientRequestId(ctx.idempotencyKey),
    });
    return mapSendResultToToolOutput(
      res,
      args.conversationId,
      'WhatsApp chat',
      `Sent WhatsApp reply to ${args.conversationId}`,
    );
  };

  registry.register({
    name: 'whatsapp_send_reply',
    description:
      'Send a free-text WhatsApp reply inside the 24-hour customer window. Multi-recipient sends (>1 recipient) or requireWhatsappApproval=true require approval. Fails cleanly with CONFLICT if the 24-hour window is closed.',
    section: 'whatsapp',
    requiredLevel: 'EDIT',
    riskTier: async (args, ctx) => {
      if (hasMultipleOutboundWhatsappRecipients(`conv:${args.conversationId}`, ctx)) {
        return 'WRITE_APPROVAL';
      }
      return (await deps.settings.get('ai.requireWhatsappApproval'))
        ? 'WRITE_APPROVAL'
        : 'WRITE_STANDARD';
    },
    preview: (args) => `Send WhatsApp reply on ${args.conversationId}: "${args.text}"`,
    parameters: {
      type: 'object',
      properties: {
        conversationId: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['conversationId', 'text'],
      additionalProperties: false,
    },
    schema: z
      .object({
        conversationId: z.string().min(1),
        text: z.string().trim().min(1).max(4096),
      })
      .strict(),
    reconcile: (args, ctx) => executeSingleReply(args, ctx),
    execute: executeSingleReply,
  });

  const executeSingleTemplate = async (
    args: {
      conversationId?: string | undefined;
      phone?: string | undefined;
      name?: string | undefined;
      templateId: string;
      variables: Record<string, string>;
      headerMediaLink?: string | undefined;
    },
    ctx: ToolExecutionContext,
  ): Promise<ToolSuccessOutput> => {
    const clientRequestId = toClientRequestId(ctx.idempotencyKey);
    if (args.conversationId) {
      const res = await deps.whatsapp.sendTemplate(ctx.actor, args.conversationId, {
        templateId: args.templateId,
        variables: args.variables,
        ...(args.headerMediaLink ? { headerMediaLink: args.headerMediaLink } : {}),
        clientRequestId,
      });
      return mapSendResultToToolOutput(
        res,
        args.conversationId,
        'WhatsApp chat',
        `Sent WhatsApp template ${args.templateId} to ${args.conversationId}`,
      );
    }

    const started = await deps.whatsapp.startConversation(ctx.actor, {
      phone: args.phone!,
      ...(args.name ? { name: args.name } : {}),
      templateId: args.templateId,
      variables: args.variables,
      ...(args.headerMediaLink ? { headerMediaLink: args.headerMediaLink } : {}),
      clientRequestId,
    });
    return mapSendResultToToolOutput(
      started,
      started.conversation.id,
      started.conversation.customerName ?? args.phone!,
      `Started WhatsApp chat with ${args.phone}`,
    );
  };

  registry.register({
    name: 'whatsapp_send_template',
    description:
      'Send an approved WhatsApp template into an existing conversation (or start a new chat by phone), even outside the 24-hour window.',
    section: 'whatsapp',
    requiredLevel: 'EDIT',
    riskTier: async (args, ctx) => {
      const key = args.conversationId
        ? `conv:${args.conversationId}`
        : `phone:${args.phone ?? ''}`;
      if (hasMultipleOutboundWhatsappRecipients(key, ctx)) {
        return 'WRITE_APPROVAL';
      }
      return (await deps.settings.get('ai.requireWhatsappApproval'))
        ? 'WRITE_APPROVAL'
        : 'WRITE_STANDARD';
    },
    preview: (args) =>
      `Send WhatsApp template ${args.templateId} to ${args.conversationId ?? args.phone ?? 'customer'}${
        Object.keys(args.variables).length > 0 ? ` (${JSON.stringify(args.variables)})` : ''
      }`,
    parameters: {
      type: 'object',
      properties: {
        conversationId: { type: 'string' },
        phone: { type: 'string', description: 'Use when no conversationId exists yet.' },
        name: { type: 'string' },
        templateId: { type: 'string' },
        variables: { type: 'object', additionalProperties: { type: 'string' } },
        headerMediaLink: { type: 'string' },
      },
      required: ['templateId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        conversationId: z.string().min(1).optional(),
        phone: z.string().trim().min(6).max(20).optional(),
        name: z.string().trim().max(120).optional(),
        templateId: z.string().trim().min(1),
        variables: z.record(z.string(), z.string().max(1024)).default({}),
        headerMediaLink: z
          .string()
          .trim()
          .url()
          .refine((v) => v.startsWith('https://'), 'Must be https://')
          .optional(),
      })
      .strict()
      .refine((v) => Boolean(v.conversationId || v.phone), {
        message: 'Provide conversationId or phone',
      }),
    reconcile: (args, ctx) => executeSingleTemplate(args, ctx),
    execute: executeSingleTemplate,
  });

  const executeBatch = async (
    args: { items: BatchItemInput[] },
    ctx: ToolExecutionContext,
  ): Promise<ToolSuccessOutput> => {
    const subActions: AiRunAction[] = [];
    const itemResults: Array<Record<string, unknown>> = [];
    const riskTier: AiRunAction['riskTier'] =
      args.items.length > 1 ? 'WRITE_APPROVAL' : 'WRITE_STANDARD';

    for (let idx = 0; idx < args.items.length; idx++) {
      const item = args.items[idx]!;
      const subKey = `${ctx.idempotencyKey}:${idx}`;
      const callId = `batch_${ctx.runId}_${ctx.step}_${ctx.callIndex}_${idx}`;
      const itemCtx: ToolExecutionContext = {
        ...ctx,
        callIndex: idx,
        idempotencyKey: subKey,
      };

      try {
        const out =
          item.kind === 'REPLY'
            ? await executeSingleReply(
                { conversationId: item.conversationId!, text: item.text! },
                itemCtx,
              )
            : await executeSingleTemplate(
                {
                  conversationId: item.conversationId,
                  phone: item.phone,
                  name: item.name,
                  templateId: item.templateId!,
                  variables: item.variables,
                  headerMediaLink: item.headerMediaLink,
                },
                itemCtx,
              );

        const subAction: AiRunAction = {
          callId,
          step: ctx.step,
          toolName: item.kind === 'REPLY' ? 'whatsapp_send_reply' : 'whatsapp_send_template',
          riskTier,
          status: out.status ?? 'SUCCEEDED',
          summary: out.summary,
          ...(out.targetRef ? { targetRef: out.targetRef } : {}),
          ...(out.errorCode ? { errorCode: out.errorCode } : {}),
          ...(out.errorMessage ? { errorMessage: out.errorMessage } : {}),
          idempotencyKey: subKey,
        };
        await ctx.recordSubAction?.(subAction);
        subActions.push(subAction);
        itemResults.push({
          index: idx,
          target: item.conversationId ?? item.phone,
          status: subAction.status,
          summary: subAction.summary,
          ...(subAction.errorCode ? { errorCode: subAction.errorCode } : {}),
        });
      } catch (err) {
        const uncertain = isUncertainExternalError(err);
        const appErr =
          err instanceof AppError ? err : AppError.internal('INTERNAL', undefined, err);
        const errorCode =
          err instanceof WaAgentError && err.waCode ? err.waCode : appErr.code;
        const target = item.conversationId ?? item.phone ?? `item_${idx}`;
        const subAction: AiRunAction = {
          callId,
          step: ctx.step,
          toolName: item.kind === 'REPLY' ? 'whatsapp_send_reply' : 'whatsapp_send_template',
          riskTier,
          status: uncertain ? 'UNKNOWN' : 'FAILED',
          summary: uncertain
            ? `WhatsApp send to ${target} outcome unknown: ${appErr.message}`
            : `WhatsApp send to ${target} failed: ${appErr.message}`,
          ...(item.conversationId
            ? {
                targetRef: {
                  kind: 'WHATSAPP' as const,
                  id: item.conversationId,
                  label: 'WhatsApp chat',
                },
              }
            : {}),
          errorCode,
          errorMessage: appErr.message,
          idempotencyKey: subKey,
        };
        await ctx.recordSubAction?.(subAction);
        subActions.push(subAction);
        itemResults.push({
          index: idx,
          target,
          status: subAction.status,
          errorCode,
          errorMessage: appErr.message,
        });
      }
    }

    const succeededCount = subActions.filter((a) => a.status === 'SUCCEEDED').length;
    const unknownCount = subActions.filter((a) => a.status === 'UNKNOWN').length;
    const failedCount = subActions.filter((a) => a.status === 'FAILED').length;
    const overallStatus: ToolSuccessOutput['status'] =
      unknownCount > 0
        ? 'UNKNOWN'
        : succeededCount === 0 && failedCount > 0
          ? 'FAILED'
          : 'SUCCEEDED';

    const parts: string[] = [`${succeededCount}/${subActions.length} WhatsApp message(s) sent`];
    if (failedCount > 0) parts.push(`${failedCount} failed`);
    if (unknownCount > 0) parts.push(`${unknownCount} unknown`);

    return {
      status: overallStatus,
      summary: parts.join(', '),
      data: { items: itemResults, succeededCount, failedCount, unknownCount },
      subActions,
      verifiedRefs: subActions.flatMap((a) => (a.targetRef ? [a.targetRef] : [])),
    };
  };

  registry.register({
    name: 'whatsapp_send_batch',
    description:
      'Send WhatsApp replies or approved templates to multiple conversations/recipients in one batch. Always requires staff approval when >1 recipient or requireWhatsappApproval=true, and isolates per-thread failures.',
    section: 'whatsapp',
    requiredLevel: 'EDIT',
    riskTier: async (args, ctx) => {
      if (args.items.length > 1) return 'WRITE_APPROVAL';
      const only = args.items[0];
      const key = only?.conversationId
        ? `conv:${only.conversationId}`
        : `phone:${only?.phone ?? '0'}`;
      if (hasMultipleOutboundWhatsappRecipients(key, ctx)) return 'WRITE_APPROVAL';
      return (await deps.settings.get('ai.requireWhatsappApproval'))
        ? 'WRITE_APPROVAL'
        : 'WRITE_STANDARD';
    },
    preview: (args) =>
      `Send WhatsApp batch (${args.items.length} message(s)):\n${args.items
        .map((it, idx) => previewBatchItem(it, idx))
        .join('\n')}`,
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['REPLY', 'TEMPLATE'] },
              conversationId: { type: 'string' },
              phone: { type: 'string' },
              name: { type: 'string' },
              text: { type: 'string' },
              templateId: { type: 'string' },
              variables: { type: 'object', additionalProperties: { type: 'string' } },
              headerMediaLink: { type: 'string' },
            },
            additionalProperties: false,
          },
        },
      },
      required: ['items'],
      additionalProperties: false,
    },
    schema: z
      .object({
        items: z.array(batchItemSchema).min(1).max(25),
      })
      .strict(),
    reconcile: (args, ctx) => executeBatch(args, ctx),
    execute: executeBatch,
  });
}
