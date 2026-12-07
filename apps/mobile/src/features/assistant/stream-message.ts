import { fetch as expoFetch } from 'expo/fetch';
import type { AssistantSseEventDto } from '@vastu/contracts';
import {
  parseAssistantSseChunk,
  type AssistantDoneEvent,
} from '@/lib/assistant-stream';
import { API_URL } from '@/lib/config';

/**
 * Streams an assistant turn over SSE using Expo's Fetch API (`ReadableStream`) so status updates,
 * tool results, and text deltas render in real time on Android and iOS.
 */
export async function streamMobileAssistantMessage(opts: {
  conversationId: string;
  content: string;
  token: string;
  onEvent: (event: AssistantSseEventDto) => void;
}): Promise<AssistantDoneEvent> {
  const res = await expoFetch(
    `${API_URL}/assistant/conversations/${encodeURIComponent(opts.conversationId)}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        'X-Client': 'mobile',
        Authorization: `Bearer ${opts.token}`,
      },
      body: JSON.stringify({ content: opts.content }),
    },
  );

  if (!res.ok) {
    let msg = 'The response was interrupted. Check the conversation before retrying.';
    try {
      const json = (await res.json()) as {
        message?: string;
        error?: { message?: string };
      };
      msg = json.error?.message ?? json.message ?? msg;
    } catch {
      // Ignore non-JSON error bodies
    }
    throw new Error(msg);
  }

  let doneEvent: AssistantDoneEvent | null = null;
  const handleEvents = (events: AssistantSseEventDto[]) => {
    for (const ev of events) {
      opts.onEvent(ev);
      if (ev.type === 'error') throw new Error(ev.message);
      if (ev.type === 'done') doneEvent = ev;
    }
  };

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseAssistantSseChunk(buffer);
      buffer = parsed.rest;
      handleEvents(parsed.events);
    }

    if (buffer.trim()) {
      handleEvents(parseAssistantSseChunk(`${buffer}\n\n`).events);
    }
  } else {
    const body = await res.text();
    handleEvents(parseAssistantSseChunk(`${body}\n\n`).events);
  }

  if (!doneEvent) {
    throw new Error('The response was interrupted. Check the conversation before retrying.');
  }
  return doneEvent;
}
