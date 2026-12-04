import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SettingKey, SettingValue } from '@vastu/contracts';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import { errorHandler } from '@/shared/http/error-handler.js';
import { signAccessToken } from '@/shared/http/jwt.util.js';
import {
  CreateConversationUseCase,
  DeleteConversationUseCase,
  GetConversationUseCase,
  ListConversationsUseCase,
  SubmitMessageFeedbackUseCase,
} from '../application/conversations.usecases.js';
import { RunAssistantTurnUseCase } from '../application/orchestrator.usecase.js';
import { FakeAssistantRepository, ScriptedLlmAdapter } from '../application/testing/fakes.js';
import { GetAssistantStatusUseCase } from '../application/usecases/getAssistantStatus.usecase.js';
import {
  makeCreateConversationController,
  makeDeleteConversationController,
  makeGetAssistantStatusController,
  makeGetConversationController,
  makeListConversationsController,
  makeSubmitMessageFeedbackController,
} from './assistant.controller.js';
import { buildAssistantRouter } from './assistant.route.js';
import { makeStreamAssistantMessageController } from './assistant.sse.controller.js';

const SALES_A_ID = '507f1f77bcf86cd799439011';
const SALES_B_ID = '507f1f77bcf86cd799439012';

class FakeSettings implements SettingsPublicContract {
  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    if (key === 'ai.enabled') return true as SettingValue<K>;
    return false as SettingValue<K>;
  }
}

describe('Assistant conversation & SSE routes', () => {
  let base = '';
  let server: ReturnType<ReturnType<typeof express>['listen']>;

  beforeAll(async () => {
    const repo = new FakeAssistantRepository();
    const settings = new FakeSettings();
    const llm = new ScriptedLlmAdapter([
      {
        content: JSON.stringify({
          answer: 'Hello from SSE!',
          citations: [],
          needsClarification: false,
        }),
        toolCalls: [],
        usage: { promptTokens: 25, completionTokens: 10 },
      },
    ]);

    const getStatus = new GetAssistantStatusUseCase(settings, llm);
    const createConversation = new CreateConversationUseCase(repo);
    const listConversations = new ListConversationsUseCase(repo);
    const getConversation = new GetConversationUseCase(repo);
    const deleteConversation = new DeleteConversationUseCase(repo);
    const submitFeedback = new SubmitMessageFeedbackUseCase(repo);
    const runTurn = new RunAssistantTurnUseCase(
      repo,
      llm,
      {
        listToolsForActor: () => [],
        executeCall: async () => {
          throw new Error('unused');
        },
      },
      settings,
    );

    const app = express();
    app.use(express.json());
    app.use(
      '/api/assistant',
      buildAssistantRouter({
        status: makeGetAssistantStatusController(getStatus),
        createConversation: makeCreateConversationController(createConversation),
        listConversations: makeListConversationsController(listConversations),
        getConversation: makeGetConversationController(getConversation),
        deleteConversation: makeDeleteConversationController(deleteConversation),
        sendMessage: makeStreamAssistantMessageController(runTurn),
        submitFeedback: makeSubmitMessageFeedbackController(submitFeedback),
      }),
    );
    app.use(errorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as AddressInfo;
        base = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });

  it('creates a conversation for Admin, blocks non-Admin (403), streams SSE events, enforces 404 isolation, and records feedback', async () => {
    const salesToken = signAccessToken(SALES_A_ID, 'SALES', false);
    const salesBlocked = await fetch(`${base}/api/assistant/conversations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${salesToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(salesBlocked.status).toBe(403);

    const tokenA = signAccessToken(SALES_A_ID, 'ADMIN', true);
    const tokenB = signAccessToken(SALES_B_ID, 'ADMIN', false);

    const createRes = await fetch(`${base}/api/assistant/conversations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { data: { id: string } };
    const convId = created.data.id;

    // User B gets 404 on User A's conversation
    const forbiddenGet = await fetch(`${base}/api/assistant/conversations/${convId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(forbiddenGet.status).toBe(404);

    // User A sends a prompt and receives SSE frames
    const sseRes = await fetch(`${base}/api/assistant/conversations/${convId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Give me a quick summary' }),
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
    const rawStream = await sseRes.text();
    expect(rawStream).toContain('event: status');
    expect(rawStream).toContain('event: delta');
    expect(rawStream).toContain('event: done');
    expect(rawStream).toContain('Hello from SSE!');

    // Load thread detail and submit feedback
    const detailRes = await fetch(`${base}/api/assistant/conversations/${convId}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      data: {
        conversation: { title: string };
        messages: Array<{ id: string; role: string }>;
      };
    };
    expect(detail.data.conversation.title).toBe('Give me a quick summary');
    expect(detail.data.messages).toHaveLength(2);

    const assistantMsg = detail.data.messages.find((m) => m.role === 'assistant')!;
    const fbRes = await fetch(`${base}/api/assistant/messages/${assistantMsg.id}/feedback`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 'up', reason: 'Fast' }),
    });
    expect(fbRes.status).toBe(200);
  });
});
