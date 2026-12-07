import {
  assistantSseEventSchema,
  type AssistantActionItemDto,
  type AssistantCitationDto,
  type AssistantConversationDetailDto,
  type AssistantConversationSummaryDto,
  type AssistantFormRequestDto,
  type AssistantMessageDto,
  type AssistantPendingApprovalDto,
  type AssistantSseEventDto,
} from '@vastu/contracts';

export type AssistantDoneEvent = Extract<AssistantSseEventDto, { type: 'done' }>;

export interface LiveTurnState {
  statusText: string;
  activeCallIds: Record<string, string>;
  activeToolNames: string[];
  actions: AssistantActionItemDto[];
  approvals: AssistantPendingApprovalDto[];
  forms: AssistantFormRequestDto[];
  citations: AssistantCitationDto[];
  answer: string;
  done: boolean;
  messageId: string | null;
  runId: string | null;
  doneEvent: AssistantDoneEvent | null;
  error: string | null;
}

export function initialLiveTurnState(): LiveTurnState {
  return {
    statusText: 'Starting…',
    activeCallIds: {},
    activeToolNames: [],
    actions: [],
    approvals: [],
    forms: [],
    citations: [],
    answer: '',
    done: false,
    messageId: null,
    runId: null,
    doneEvent: null,
    error: null,
  };
}

export function parseAssistantSseChunk(buffer: string): {
  events: AssistantSseEventDto[];
  rest: string;
} {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const parts = normalized.split('\n\n');
  const rest = parts.pop() ?? '';
  const events: AssistantSseEventDto[] = [];

  for (const frame of parts) {
    const dataLine = frame
      .split('\n')
      .find((line) => line.startsWith('data:'));
    if (!dataLine) continue;
    const raw = dataLine.slice(5).trim();
    if (!raw) continue;
    try {
      const parsed = assistantSseEventSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        events.push(parsed.data);
      }
    } catch {
      // Ignore malformed comment/heartbeat frames
    }
  }

  return { events, rest };
}

export function applyAssistantSseEvent(
  state: LiveTurnState,
  event: AssistantSseEventDto,
): LiveTurnState {
  switch (event.type) {
    case 'status':
      return { ...state, statusText: event.message };
    case 'tool_call': {
      const activeCallIds = { ...state.activeCallIds, [event.callId]: event.toolName };
      return {
        ...state,
        statusText: 'Working on it…',
        activeCallIds,
        activeToolNames: Object.values(activeCallIds),
      };
    }
    case 'tool_result': {
      const activeCallIds = { ...state.activeCallIds };
      delete activeCallIds[event.action.callId];
      return {
        ...state,
        activeCallIds,
        activeToolNames: Object.values(activeCallIds),
        actions: [...state.actions, event.action],
      };
    }
    case 'approval_required':
      return {
        ...state,
        approvals: [...state.approvals, event.approval],
      };
    case 'form_request':
      return {
        ...state,
        forms: [...state.forms, event.form],
      };
    case 'delta':
      return {
        ...state,
        answer: state.answer + event.text,
      };
    case 'citation':
      return {
        ...state,
        citations: [...state.citations, event.citation],
      };
    case 'done':
      return {
        ...state,
        done: true,
        messageId: event.messageId,
        runId: event.runId,
        doneEvent: event,
        answer: event.response.answer,
        citations: event.response.citations,
        forms: event.response.formRequests ?? state.forms,
      };
    case 'error':
      return {
        ...state,
        done: true,
        error: event.message,
      };
  }
}

/**
 * Suppresses the optimistic `pendingMessage` bubble once the persisted `messages` list already
 * ends with that exact user message, preventing duplicate user bubbles during refetch races.
 */
export function shouldShowPendingMessage(
  messages: readonly AssistantMessageDto[],
  pendingMessage: string | null,
): boolean {
  if (!pendingMessage) return false;
  const last = messages[messages.length - 1];
  if (last && last.role === 'user' && last.content.trim() === pendingMessage.trim()) {
    return false;
  }
  return true;
}

/**
 * Commits a completed SSE turn directly into the conversation detail cache so the user message
 * and assistant reply render immediately without waiting on a stale-cache window or refetch.
 */
export function appendCompletedTurn(
  prev: AssistantConversationDetailDto | undefined,
  params: {
    conversation: AssistantConversationSummaryDto;
    userContent: string;
    doneEvent: AssistantDoneEvent;
    nowIso?: string;
  },
): AssistantConversationDetailDto {
  const existing = prev?.messages ?? [];
  if (existing.some((m) => m.id === params.doneEvent.messageId)) {
    return prev!;
  }

  const now = params.nowIso ?? new Date().toISOString();
  const nextMessages = [...existing];
  const last = nextMessages[nextMessages.length - 1];
  const trimmedUser = params.userContent.trim();
  const hasTrailingUser = last?.role === 'user' && last.content.trim() === trimmedUser;

  if (!hasTrailingUser) {
    nextMessages.push({
      id: `local-user-${params.doneEvent.messageId}`,
      conversationId: params.conversation.id,
      runId: null,
      role: 'user',
      content: trimmedUser,
      citations: [],
      actionsTaken: [],
      partialFailures: [],
      pendingApprovals: [],
      feedback: null,
      createdAt: now,
    });
  }

  const { response } = params.doneEvent;
  nextMessages.push({
    id: params.doneEvent.messageId,
    conversationId: params.conversation.id,
    runId: params.doneEvent.runId,
    role: 'assistant',
    content: response.answer,
    citations: response.citations,
    actionsTaken: response.actionsTaken,
    partialFailures: response.partialFailures,
    pendingApprovals: response.pendingApprovals,
    ...(response.formRequests ? { formRequests: response.formRequests } : {}),
    feedback: null,
    createdAt: now,
  });

  return {
    conversation: {
      ...(prev?.conversation ?? params.conversation),
      lastMessageAt: now,
    },
    messages: nextMessages,
    ...(prev?.latestRun !== undefined ? { latestRun: prev.latestRun } : {}),
  };
}
