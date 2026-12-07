import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AssistantConversationSummaryDto, AssistantMessageDto } from '@vastu/contracts';
import {
  appendCompletedTurn,
  applyAssistantSseEvent,
  initialLiveTurnState,
  parseAssistantSseChunk,
  shouldShowPendingMessage,
  type AssistantDoneEvent,
} from './assistant-stream';

const conv: AssistantConversationSummaryDto = {
  id: 'conv-1',
  title: 'Today summary',
  lastMessageAt: '2026-12-07T09:00:00.000Z',
  createdAt: '2026-12-07T09:00:00.000Z',
};

const sampleDone: AssistantDoneEvent = {
  type: 'done',
  messageId: 'msg-2',
  runId: 'run-1',
  response: {
    answer: 'You have 3 overdue follow-ups.',
    citations: [],
    needsClarification: false,
    actionsTaken: [
      {
        callId: 'call-1',
        step: 1,
        toolName: 'list_leads',
        riskTier: 'READ',
        status: 'SUCCEEDED',
        summary: 'Checked leads',
      },
    ],
    partialFailures: [],
    pendingApprovals: [],
    retrievalFound: true,
    citationsValid: true,
  },
};

function makeUserMsg(id: string, content: string): AssistantMessageDto {
  return {
    id,
    conversationId: conv.id,
    runId: null,
    role: 'user',
    content,
    citations: [],
    actionsTaken: [],
    partialFailures: [],
    pendingApprovals: [],
    feedback: null,
    createdAt: '2026-12-07T09:00:01.000Z',
  };
}

describe('mobile assistant stream helpers', () => {
  it('parses SSE chunks across partial frames, CRLF, and ignores invalid frames', () => {
    const chunk1 = 'event: status\r\ndata: {"type":"status","message":"Looking..."}\r\n\r\ndata: {"type":"del';
    const first = parseAssistantSseChunk(chunk1);
    assert.equal(first.events.length, 1);
    assert.deepEqual(first.events[0], { type: 'status', message: 'Looking...' });
    assert.equal(first.rest, 'data: {"type":"del');

    const chunk2 = `${first.rest}ta","text":"Hello "}\n\n: heartbeat\n\ndata: {bad json}\n\ndata: ${JSON.stringify(sampleDone)}\n\n`;
    const second = parseAssistantSseChunk(chunk2);
    assert.equal(second.rest, '');
    assert.equal(second.events.length, 2);
    assert.deepEqual(second.events[0], { type: 'delta', text: 'Hello ' });
    assert.equal(second.events[1]?.type, 'done');
  });

  it('applies streaming events into LiveTurnState', () => {
    let state = initialLiveTurnState();
    state = applyAssistantSseEvent(state, { type: 'status', message: 'Checking leads…' });
    state = applyAssistantSseEvent(state, {
      type: 'tool_call',
      callId: 'call-1',
      toolName: 'list_leads',
      step: 0,
    });
    assert.equal(state.statusText, 'Working on it…');
    assert.deepEqual(state.activeToolNames, ['list_leads']);

    state = applyAssistantSseEvent(state, {
      type: 'tool_result',
      action: sampleDone.response.actionsTaken[0]!,
    });
    assert.deepEqual(state.activeToolNames, []);
    assert.equal(state.actions.length, 1);

    state = applyAssistantSseEvent(state, { type: 'delta', text: 'You have ' });
    state = applyAssistantSseEvent(state, { type: 'delta', text: '3 overdue.' });
    assert.equal(state.answer, 'You have 3 overdue.');

    state = applyAssistantSseEvent(state, sampleDone);
    assert.equal(state.done, true);
    assert.equal(state.messageId, 'msg-2');
    assert.equal(state.runId, 'run-1');
    assert.equal(state.answer, 'You have 3 overdue follow-ups.');
    assert.equal(state.doneEvent?.messageId, 'msg-2');
  });

  it('suppresses pendingMessage when the trailing user message is already persisted', () => {
    assert.equal(shouldShowPendingMessage([], 'Hi'), true);
    assert.equal(shouldShowPendingMessage([], null), false);
    assert.equal(shouldShowPendingMessage([makeUserMsg('m1', 'What is due today?')], 'What is due today?'), false);
    assert.equal(shouldShowPendingMessage([makeUserMsg('m1', 'Earlier prompt')], 'New prompt'), true);
  });

  it('commits completed turn to cache without duplicating user or assistant messages', () => {
    const initial = appendCompletedTurn(undefined, {
      conversation: conv,
      userContent: 'What is due today?',
      doneEvent: sampleDone,
      nowIso: '2026-12-07T09:01:00.000Z',
    });
    assert.equal(initial.messages.length, 2);
    assert.equal(initial.messages[0]?.role, 'user');
    assert.equal(initial.messages[0]?.content, 'What is due today?');
    assert.equal(initial.messages[1]?.id, 'msg-2');
    assert.equal(initial.messages[1]?.content, 'You have 3 overdue follow-ups.');

    // If the user message was already in cache, do not duplicate it
    const withPersistedUser = appendCompletedTurn(
      {
        conversation: conv,
        messages: [makeUserMsg('server-user-1', 'What is due today?')],
      },
      {
        conversation: conv,
        userContent: 'What is due today?',
        doneEvent: sampleDone,
        nowIso: '2026-12-07T09:01:00.000Z',
      },
    );
    assert.equal(withPersistedUser.messages.length, 2);
    assert.equal(withPersistedUser.messages[0]?.id, 'server-user-1');
    assert.equal(withPersistedUser.messages[1]?.id, 'msg-2');

    // Duplicate doneEvent.messageId is a no-op
    const deduped = appendCompletedTurn(withPersistedUser, {
      conversation: conv,
      userContent: 'What is due today?',
      doneEvent: sampleDone,
    });
    assert.equal(deduped, withPersistedUser);
  });
});
