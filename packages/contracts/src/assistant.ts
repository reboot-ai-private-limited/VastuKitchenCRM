import { z } from 'zod';
import { sectionSchema } from './permissions.js';

export const ASSISTANT_REF_KINDS = [
  'LEAD',
  'CUSTOMER',
  'PROPOSAL',
  'PROJECT',
  'OPS',
  'POST',
  'DOC',
  'TODO',
  'COMPLAINT',
  'WHATSAPP',
  'STOCK',
  'EMPLOYEE',
] as const;
export const assistantRefKindSchema = z.enum(ASSISTANT_REF_KINDS);
export type AssistantRefKind = z.infer<typeof assistantRefKindSchema>;

export const assistantCitationSchema = z
  .object({
    kind: assistantRefKindSchema,
    id: z.string().min(1),
    label: z.string().min(1),
    subId: z.string().min(1).optional(),
  })
  .strict();
export type AssistantCitationDto = z.infer<typeof assistantCitationSchema>;

export const ASSISTANT_RISK_TIERS = ['READ', 'WRITE_STANDARD', 'WRITE_APPROVAL'] as const;
export const assistantRiskTierSchema = z.enum(ASSISTANT_RISK_TIERS);
export type AssistantRiskTier = z.infer<typeof assistantRiskTierSchema>;

export const ASSISTANT_ACTION_STATUSES = [
  'SUCCEEDED',
  'FAILED',
  'SKIPPED',
  'PENDING_APPROVAL',
  'UNKNOWN',
] as const;
export const assistantActionStatusSchema = z.enum(ASSISTANT_ACTION_STATUSES);
export type AssistantActionStatus = z.infer<typeof assistantActionStatusSchema>;

export const assistantActionItemSchema = z
  .object({
    callId: z.string().min(1),
    step: z.number().int().nonnegative(),
    toolName: z.string().min(1),
    riskTier: assistantRiskTierSchema,
    status: assistantActionStatusSchema,
    summary: z.string().min(1),
    targetRef: assistantCitationSchema.optional(),
    errorCode: z.string().optional(),
    errorMessage: z.string().optional(),
  })
  .strict();
export type AssistantActionItemDto = z.infer<typeof assistantActionItemSchema>;

export const ASSISTANT_APPROVAL_STATUSES = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'EXPIRED',
  'EXECUTED',
  'FAILED',
  'UNKNOWN',
] as const;
export const assistantApprovalStatusSchema = z.enum(ASSISTANT_APPROVAL_STATUSES);
export type AssistantApprovalStatus = z.infer<typeof assistantApprovalStatusSchema>;

export const assistantPendingApprovalSchema = z
  .object({
    id: z.string().min(1),
    runId: z.string().min(1),
    conversationId: z.string().min(1),
    toolName: z.string().min(1),
    section: sectionSchema,
    previewSummary: z.string().min(1),
    status: assistantApprovalStatusSchema,
    expiresAt: z.string().min(1),
    createdAt: z.string().min(1),
  })
  .strict();
export type AssistantPendingApprovalDto = z.infer<typeof assistantPendingApprovalSchema>;

export const ASSISTANT_FORM_KINDS = [
  'CREATE_LEAD',
  'CREATE_PROJECT',
  'RAISE_COMPLAINT',
  'CREATE_TODO',
  'CREATE_CUSTOMER',
  'CREATE_STOCK_ITEM',
  'CREATE_STAFF_DRAFT',
] as const;
export const assistantFormKindSchema = z.enum(ASSISTANT_FORM_KINDS);
export type AssistantFormKind = z.infer<typeof assistantFormKindSchema>;

export const ASSISTANT_FORM_STATUSES = ['OPEN', 'SUBMITTED', 'CANCELLED'] as const;
export const assistantFormStatusSchema = z.enum(ASSISTANT_FORM_STATUSES);
export type AssistantFormStatus = z.infer<typeof assistantFormStatusSchema>;

export const assistantFormOptionSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    sublabel: z.string().optional(),
  })
  .strict();
export type AssistantFormOptionDto = z.infer<typeof assistantFormOptionSchema>;

export const assistantFormOptionsMapSchema = z
  .object({
    projects: z.array(assistantFormOptionSchema).optional(),
    leads: z.array(assistantFormOptionSchema).optional(),
    customers: z.array(assistantFormOptionSchema).optional(),
    staff: z.array(assistantFormOptionSchema).optional(),
  })
  .strict();
export type AssistantFormOptionsMapDto = z.infer<typeof assistantFormOptionsMapSchema>;

export const assistantFormRequestSchema = z
  .object({
    id: z.string().min(1),
    kind: assistantFormKindSchema,
    title: z.string().min(1),
    description: z.string().optional(),
    status: assistantFormStatusSchema,
    initialValues: z.record(z.string(), z.unknown()).default({}),
    options: assistantFormOptionsMapSchema.optional(),
    submittedValues: z.record(z.string(), z.unknown()).optional(),
    submittedRef: assistantCitationSchema.optional(),
    submittedSummary: z.string().optional(),
  })
  .strict();
export type AssistantFormRequestDto = z.infer<typeof assistantFormRequestSchema>;

/** Final turn structured output requested from the LLM before server-verified ledger attachment. */
export const assistantModelOutputSchema = z
  .object({
    answer: z.string().min(1),
    citations: z.array(assistantCitationSchema).default([]),
    needsClarification: z.boolean().default(false),
  })
  .strict();
export type AssistantModelOutputDto = z.infer<typeof assistantModelOutputSchema>;

/** Full authoritative assistant turn envelope: `actionsTaken`, `partialFailures` and `pendingApprovals` come from `ai_runs`. */
export const AssistantResponseSchema = z
  .object({
    answer: z.string().min(1),
    citations: z.array(assistantCitationSchema),
    needsClarification: z.boolean(),
    actionsTaken: z.array(assistantActionItemSchema),
    partialFailures: z.array(assistantActionItemSchema),
    pendingApprovals: z.array(assistantPendingApprovalSchema),
    formRequests: z.array(assistantFormRequestSchema).optional(),
    retrievalFound: z.boolean(),
    citationsValid: z.boolean(),
  })
  .strict();
export type AssistantResponseDto = z.infer<typeof AssistantResponseSchema>;

export const assistantQuickPromptSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  prompt: z.string().min(1),
  section: sectionSchema.optional(),
});
export type AssistantQuickPromptDto = z.infer<typeof assistantQuickPromptSchema>;

export const assistantStatusSchema = z.object({
  enabled: z.boolean(),
  configured: z.boolean(),
  pilotAdminOnly: z.boolean(),
  requireWhatsappApproval: z.boolean(),
  quickPrompts: z.array(assistantQuickPromptSchema),
});
export type AssistantStatusDto = z.infer<typeof assistantStatusSchema>;

export const assistantIdParamsSchema = z.object({
  id: z.string().min(1),
});
export type AssistantIdParamsDto = z.infer<typeof assistantIdParamsSchema>;

export const createAssistantConversationBodySchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});
export type CreateAssistantConversationBodyDto = z.infer<
  typeof createAssistantConversationBodySchema
>;

export const sendAssistantMessageBodySchema = z.object({
  content: z.string().trim().min(1).max(4000),
});
export type SendAssistantMessageBodyDto = z.infer<typeof sendAssistantMessageBodySchema>;

export const assistantFeedbackRatingSchema = z.enum(['up', 'down']);
export type AssistantFeedbackRating = z.infer<typeof assistantFeedbackRatingSchema>;

export const assistantMessageFeedbackBodySchema = z.object({
  rating: assistantFeedbackRatingSchema,
  reason: z.string().trim().max(500).optional(),
});
export type AssistantMessageFeedbackBodyDto = z.infer<typeof assistantMessageFeedbackBodySchema>;

export const assistantMessageFeedbackSchema = z.object({
  rating: assistantFeedbackRatingSchema,
  reason: z.string().nullable(),
});
export type AssistantMessageFeedbackDto = z.infer<typeof assistantMessageFeedbackSchema>;

export const assistantConversationSummarySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  lastMessageAt: z.string(),
  createdAt: z.string(),
});
export type AssistantConversationSummaryDto = z.infer<typeof assistantConversationSummarySchema>;

export const assistantConversationListSchema = z.object({
  items: z.array(assistantConversationSummarySchema),
});
export type AssistantConversationListDto = z.infer<typeof assistantConversationListSchema>;

export const assistantMessageDtoSchema = z.object({
  id: z.string().min(1),
  conversationId: z.string().min(1),
  runId: z.string().nullable(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  citations: z.array(assistantCitationSchema),
  actionsTaken: z.array(assistantActionItemSchema),
  partialFailures: z.array(assistantActionItemSchema),
  pendingApprovals: z.array(assistantPendingApprovalSchema),
  formRequests: z.array(assistantFormRequestSchema).optional(),
  feedback: assistantMessageFeedbackSchema.nullable(),
  createdAt: z.string(),
});
export type AssistantMessageDto = z.infer<typeof assistantMessageDtoSchema>;

export const assistantRunStatuses = [
  'RUNNING',
  'AWAITING_APPROVAL',
  'COMPLETED',
  'PARTIAL',
  'FAILED',
] as const;
export const assistantRunStatusSchema = z.enum(assistantRunStatuses);
export type AssistantRunStatusDto = z.infer<typeof assistantRunStatusSchema>;

export const assistantRunSummarySchema = z.object({
  id: z.string().min(1),
  status: assistantRunStatusSchema,
  actions: z.array(assistantActionItemSchema),
  pendingApprovals: z.array(assistantPendingApprovalSchema),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type AssistantRunSummaryDto = z.infer<typeof assistantRunSummarySchema>;

export const assistantConversationDetailSchema = z.object({
  conversation: assistantConversationSummarySchema,
  messages: z.array(assistantMessageDtoSchema),
  latestRun: assistantRunSummarySchema.nullable().optional(),
});
export type AssistantConversationDetailDto = z.infer<typeof assistantConversationDetailSchema>;

export const assistantApprovalDecisionResultSchema = z.object({
  approval: assistantPendingApprovalSchema,
  action: assistantActionItemSchema.nullable(),
  actions: z.array(assistantActionItemSchema).optional(),
  alreadyProcessed: z.boolean(),
});
export type AssistantApprovalDecisionResultDto = z.infer<
  typeof assistantApprovalDecisionResultSchema
>;

export const assistantFormParamsSchema = z.object({
  id: z.string().min(1),
  formId: z.string().min(1),
});
export type AssistantFormParamsDto = z.infer<typeof assistantFormParamsSchema>;

export const submitAssistantFormBodySchema = z.object({
  values: z.record(z.string(), z.unknown()),
});
export type SubmitAssistantFormBodyDto = z.infer<typeof submitAssistantFormBodySchema>;

export const assistantFormSubmitResultSchema = z.object({
  form: assistantFormRequestSchema,
  action: assistantActionItemSchema.nullable(),
});
export type AssistantFormSubmitResultDto = z.infer<typeof assistantFormSubmitResultSchema>;

export const assistantSseEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status'), message: z.string() }),
  z.object({
    type: z.literal('tool_call'),
    callId: z.string(),
    toolName: z.string(),
    step: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal('tool_result'),
    action: assistantActionItemSchema,
  }),
  z.object({ type: z.literal('delta'), text: z.string() }),
  z.object({ type: z.literal('citation'), citation: assistantCitationSchema }),
  z.object({ type: z.literal('approval_required'), approval: assistantPendingApprovalSchema }),
  z.object({ type: z.literal('form_request'), form: assistantFormRequestSchema }),
  z.object({
    type: z.literal('done'),
    messageId: z.string(),
    runId: z.string(),
    response: AssistantResponseSchema,
  }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
export type AssistantSseEventDto = z.infer<typeof assistantSseEventSchema>;
