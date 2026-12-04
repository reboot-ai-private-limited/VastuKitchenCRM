import { describe, expect, it } from 'vitest';
import {
  DisabledEmbeddingAdapter,
  DisabledLlmAdapter,
  OpenAiEmbeddingAdapter,
  OpenAiLlmAdapter,
} from './openaiLlm.adapter.js';

describe('LLM & Embedding adapters', () => {
  it('routes summaries and JSON repair to their configured models', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fakeFetch = (async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
    }) as typeof fetch;
    const llm = new OpenAiLlmAdapter({
      apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1', model: 'chat-model',
      summaryModel: 'gpt-6-luna', jsonRepairModel: 'repair-model',
    }, fakeFetch);
    const messages = [{ role: 'user' as const, content: 'hi' }];
    await llm.complete({ messages });
    await llm.complete({ messages, task: 'summary' });
    await llm.complete({ messages, task: 'json_repair', jsonMode: true });
    expect(bodies.map((body) => body.model)).toEqual(['chat-model', 'gpt-6-luna', 'repair-model']);
    expect(bodies[1]?.reasoning_effort).toBe('none');
    expect(bodies[2]?.response_format).toEqual({ type: 'json_object' });
  });
  it('enables tool calling for GPT-6 Luna on Chat Completions', async () => {
    let body: Record<string, unknown> = {};
    const fakeFetch = (async (_input, init) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
    }) as typeof fetch;
    const llm = new OpenAiLlmAdapter(
      { apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6-luna' },
      fakeFetch,
    );
    await llm.complete({ messages: [{ role: 'user', content: 'hi' }], tools: [
      { name: 'lookup', description: 'Look up a record', parameters: { type: 'object', properties: {} } },
    ] });
    expect(body.reasoning_effort).toBe('none');
    expect(body.tools).toHaveLength(1);
  });
  it('disabled adapters start cleanly and report configured=false, throwing 503 if invoked', async () => {
    const llm = new DisabledLlmAdapter();
    const emb = new DisabledEmbeddingAdapter();
    expect(llm.isConfigured()).toBe(false);
    expect(emb.isConfigured()).toBe(false);
    await expect(llm.complete({ messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject(
      { statusCode: 503 },
    );
    await expect(emb.embed(['hello'])).rejects.toMatchObject({ statusCode: 503 });
  });

  it('OpenAI adapters call chat/completions (with parallel tool_calls) and embeddings over fetch', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fakeFetch: typeof fetch = (async (input, init) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, body });

      if (url.endsWith('/chat/completions')) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_1',
                      type: 'function',
                      function: { name: 'whatsapp_list', arguments: '{"limit":5}' },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 30 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          data: [{ embedding: [0.1, 0.2, 0.3] }],
          usage: { prompt_tokens: 4 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const llm = new OpenAiLlmAdapter(
      { apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
      fakeFetch,
    );
    const emb = new OpenAiEmbeddingAdapter(
      { apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1', model: 'text-embedding-3-small' },
      fakeFetch,
    );

    expect(llm.isConfigured()).toBe(true);
    expect(emb.isConfigured()).toBe(true);

    const turn = await llm.complete({
      messages: [{ role: 'user', content: 'Check messages' }],
      tools: [
        {
          name: 'whatsapp_list',
          description: 'List threads',
          parameters: { type: 'object', properties: { limit: { type: 'number' } } },
        },
      ],
    });
    expect(turn.toolCalls).toEqual([
      { id: 'call_1', name: 'whatsapp_list', rawArguments: '{"limit":5}' },
    ]);
    expect(turn.usage).toEqual({ promptTokens: 120, completionTokens: 30 });

    const vectors = await emb.embed(['Sharma kitchen']);
    expect(vectors).toEqual([[0.1, 0.2, 0.3]]);
    expect(calls).toHaveLength(2);
  });
});
