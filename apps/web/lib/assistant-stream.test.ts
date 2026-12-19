import { describe, expect, it } from 'vitest';
import {
  applyAssistantSseEvent,
  citationHref,
  initialLiveTurnState,
  parseAssistantSseChunk,
} from './assistant-stream';

describe('parseAssistantSseChunk', () => {
  it('parses complete SSE frames and retains trailing partial frame in rest', () => {
    const f1 = `event: status\ndata: ${JSON.stringify({ type: 'status', message: 'Thinking…' })}\n\n`;
    const f2 = `event: delta\ndata: ${JSON.stringify({ type: 'delta', text: 'Working' })}\n\n`;
    const partial = `event: citation\ndata: {"type":"citation"`;

    const res = parseAssistantSseChunk(f1 + f2 + partial);
    expect(res.events).toEqual([
      { type: 'status', message: 'Thinking…' },
      { type: 'delta', text: 'Working' },
    ]);
    expect(res.rest).toBe(partial);
  });
});

describe('applyAssistantSseEvent', () => {
  it('tracks live tool calls, partial failures, approval cards, citations, and done completion', () => {
    let state = initialLiveTurnState();

    state = applyAssistantSseEvent(state, { type: 'status', message: 'Checking WhatsApp…' });
    expect(state.statusText).toBe('Checking WhatsApp…');

    state = applyAssistantSseEvent(state, {
      type: 'tool_call',
      callId: 'c1',
      toolName: 'whatsapp_reply',
      step: 0,
    });
    expect(state.activeToolNames).toEqual(['whatsapp_reply']);

    state = applyAssistantSseEvent(state, {
      type: 'tool_result',
      action: {
        callId: 'c1',
        step: 0,
        toolName: 'whatsapp_reply',
        riskTier: 'WRITE_STANDARD',
        status: 'FAILED',
        summary: '24h window closed',
        errorCode: 'CONFLICT',
        errorMessage: '24h window closed',
      },
    });
    expect(state.activeToolNames).toEqual([]);
    expect(state.actions).toHaveLength(1);
    expect(state.actions[0]?.status).toBe('FAILED');

    state = applyAssistantSseEvent(state, {
      type: 'approval_required',
      approval: {
        id: 'pa_1',
        runId: 'run_1',
        conversationId: 'conv_1',
        toolName: 'leads_mark_lost',
        section: 'leads',
        previewSummary: 'Mark L9 as LOST',
        status: 'PENDING',
        expiresAt: '2026-12-05T10:00:00.000Z',
        createdAt: '2026-12-04T10:00:00.000Z',
      },
    });
    expect(state.approvals).toHaveLength(1);

    state = applyAssistantSseEvent(state, { type: 'delta', text: 'Completed triage.' });
    state = applyAssistantSseEvent(state, {
      type: 'citation',
      citation: { kind: 'WHATSAPP', id: 'w1', label: 'Sharma Chat' },
    });
    state = applyAssistantSseEvent(state, {
      type: 'done',
      messageId: 'msg_9',
      runId: 'run_1',
      response: {
        answer: 'Completed triage.',
        citations: [{ kind: 'WHATSAPP', id: 'w1', label: 'Sharma Chat' }],
        needsClarification: false,
        actionsTaken: [],
        partialFailures: state.actions,
        pendingApprovals: state.approvals,
        retrievalFound: false,
        citationsValid: true,
      },
    });

    expect(state.done).toBe(true);
    expect(state.messageId).toBe('msg_9');
    expect(state.answer).toBe('Completed triage.');
    expect(state.citations).toHaveLength(1);
  });

  it('tracks inline form_request SSE events through turn completion', () => {
    let state = initialLiveTurnState();
    state = applyAssistantSseEvent(state, {
      type: 'form_request',
      form: {
        id: 'form_r1_0_0',
        kind: 'CREATE_LEAD',
        title: 'Add lead',
        status: 'OPEN',
        initialValues: { name: 'Anita', source: 'WEBSITE' },
      },
    });
    expect(state.forms).toHaveLength(1);
    expect(state.forms[0]?.kind).toBe('CREATE_LEAD');
  });
});

describe('citationHref', () => {
  it('maps every citation ref kind to its real web route', () => {
    expect(citationHref({ kind: 'LEAD', id: 'l1', label: 'Lead' })).toBe('/leads/l1');
    expect(citationHref({ kind: 'CUSTOMER', id: 'cu1', label: 'Cust' })).toBe('/customers/cu1');
    expect(citationHref({ kind: 'PROPOSAL', id: 'pr1', label: 'Prop' })).toBe('/proposals/pr1');
    expect(citationHref({ kind: 'PROJECT', id: 'p1', label: 'Proj' })).toBe('/projects/p1');
    expect(citationHref({ kind: 'OPS', id: 'p1', label: 'Ops' })).toBe(
      '/projects/p1?tab=production',
    );
    expect(citationHref({ kind: 'POST', id: 'p1', subId: 'po1', label: 'Post' })).toBe(
      '/projects/p1?post=po1',
    );
    expect(citationHref({ kind: 'DOC', id: 'p1', subId: 'f1', label: 'Doc' })).toBe(
      '/projects/p1?file=f1&tab=docs',
    );
    expect(citationHref({ kind: 'TODO', id: 'p1', subId: 't1', label: 'Todo' })).toBe(
      '/projects/p1?tab=todos&todo=t1',
    );
    expect(citationHref({ kind: 'COMPLAINT', id: 'c1', label: 'Comp' })).toBe('/complaints/c1');
    expect(citationHref({ kind: 'WHATSAPP', id: 'w1', label: 'WA' })).toBe(
      '/whatsapp?conversation=w1',
    );
    expect(citationHref({ kind: 'STOCK', id: 's1', label: 'Stock' })).toBe('/inventory/products/s1');
    expect(citationHref({ kind: 'EMPLOYEE', id: 'e1', label: 'Emp' })).toBe('/employees/e1');
  });
});
