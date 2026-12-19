import {
  assistantSseEventSchema,
  type AssistantActionItemDto,
  type AssistantCitationDto,
  type AssistantFormRequestDto,
  type AssistantPendingApprovalDto,
  type AssistantSseEventDto,
} from '@vastu/contracts';
import { ApiError } from './api/client';
import { clearSession, getAccessToken, hasFreshToken, refreshAccessToken } from './api/session';
import { API_BASE, API_CREDENTIALS } from './api/base';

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

export function citationHref(c: AssistantCitationDto): string {
  const id = encodeURIComponent(c.id);
  const sub = c.subId ? encodeURIComponent(c.subId) : null;

  switch (c.kind) {
    case 'LEAD':
      return `/leads/${id}`;
    case 'CUSTOMER':
      return `/customers/${id}`;
    case 'PROPOSAL':
      return `/proposals/${id}`;
    case 'PROJECT':
      return `/projects/${id}`;
    case 'OPS':
      return `/projects/${id}?tab=production`;
    case 'POST':
      return sub ? `/projects/${id}?post=${sub}` : `/projects/${id}`;
    case 'DOC':
      return sub ? `/projects/${id}?file=${sub}&tab=docs` : `/projects/${id}?tab=docs`;
    case 'TODO':
      return sub ? `/projects/${id}?tab=todos&todo=${sub}` : '/todos';
    case 'COMPLAINT':
      return `/complaints/${id}`;
    case 'WHATSAPP':
      return `/whatsapp?conversation=${id}`;
    case 'STOCK':
      return `/inventory/products/${id}`;
    case 'EMPLOYEE':
      return `/employees/${id}`;
  }
}

export async function streamAssistantMessage(opts: {
  conversationId: string;
  content: string;
  onEvent: (event: AssistantSseEventDto) => void;
  signal?: AbortSignal;
}): Promise<void> {
  let token = hasFreshToken() ? getAccessToken() : await refreshAccessToken();
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');

  const doPost = (bearer: string) =>
    fetch(`${API_BASE}/api/assistant/conversations/${encodeURIComponent(opts.conversationId)}/messages`, {
      method: 'POST',
      headers: {
        'X-Client': 'web',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
      },
      credentials: API_CREDENTIALS,
      body: JSON.stringify({ content: opts.content }),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });

  let res = await doPost(token);
  if (res.status === 401) {
    const fresh = await refreshAccessToken(token);
    if (!fresh) {
      clearSession(true, 'expired');
      throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in again.');
    }
    token = fresh;
    res = await doPost(token);
  }

  if (!res.ok || !res.body) {
    let msg = 'Assistant request failed.';
    let code = 'HTTP_ERROR';
    try {
      const json = (await res.json()) as {
        message?: string;
        error?: { code?: string; message?: string };
      };
      msg = json.error?.message ?? json.message ?? msg;
      code = json.error?.code ?? code;
    } catch {
      /* ignore non-JSON body */
    }
    throw new ApiError(res.status, code, msg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let completed = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parsed = parseAssistantSseChunk(buffer);
    buffer = parsed.rest;
    for (const ev of parsed.events) {
      opts.onEvent(ev);
      if (ev.type === 'error') throw new Error(ev.message);
      if (ev.type === 'done') completed = true;
    }
  }

  if (buffer.trim()) {
    const parsed = parseAssistantSseChunk(`${buffer}\n\n`);
    for (const ev of parsed.events) {
      opts.onEvent(ev);
      if (ev.type === 'error') throw new Error(ev.message);
      if (ev.type === 'done') completed = true;
    }
  }
  if (!completed) throw new Error('The response was interrupted. Check the conversation for completed actions before retrying.');
}
