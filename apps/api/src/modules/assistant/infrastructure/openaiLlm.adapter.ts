import { AppError } from '@/shared/errors/AppError.js';
import { logger } from '@/shared/logging/logger.js';
import type {
  EmbeddingPort,
  LlmCompletionInput,
  LlmCompletionResult,
  LlmMessage,
  LlmPort,
  LlmToolCall,
} from '../domain/llm.port.js';

export interface OpenAiConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  summaryModel?: string | undefined;
  jsonRepairModel?: string | undefined;
  timeoutMs?: number;
}

export class DisabledLlmAdapter implements LlmPort {
  isConfigured(): boolean {
    return false;
  }

  async complete(_input: LlmCompletionInput): Promise<LlmCompletionResult> {
    throw AppError.unavailable('Vaastu Agent is not configured (OPENAI_API_KEY is missing).');
  }
}

export class DisabledEmbeddingAdapter implements EmbeddingPort {
  isConfigured(): boolean {
    return false;
  }

  async embed(_texts: string[]): Promise<number[][]> {
    throw AppError.unavailable('AI embeddings are not configured (OPENAI_API_KEY is missing).');
  }
}

function serializeMessage(msg: LlmMessage): Record<string, unknown> {
  if (msg.role === 'tool') {
    return { role: 'tool', tool_call_id: msg.toolCallId, content: msg.content };
  }
  if (msg.role === 'assistant' && msg.toolCalls?.length) {
    return {
      role: 'assistant',
      content: msg.content,
      tool_calls: msg.toolCalls.map((tc) => ({
        id: tc.id,
        type: 'function',
        function: { name: tc.name, arguments: tc.rawArguments },
      })),
    };
  }
  return { role: msg.role, content: msg.content };
}

export class OpenAiLlmAdapter implements LlmPort {
  constructor(
    private readonly config: OpenAiConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config.apiKey);
  }

  async complete(input: LlmCompletionInput): Promise<LlmCompletionResult> {
    const base = this.config.baseUrl.replace(/\/+$/, '');
    const model = (input.task === 'summary' ? this.config.summaryModel :
      input.task === 'json_repair' ? this.config.jsonRepairModel : undefined) ?? this.config.model;
    const body: Record<string, unknown> = {
      model,
      messages: input.messages.map(serializeMessage),
      temperature: input.temperature ?? 0.1,
    };
    if (model === 'gpt-6-luna' || model.startsWith('gpt-6-luna-')) {
      body['reasoning_effort'] = 'none';
    }
    if (input.tools?.length) {
      body['tools'] = input.tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.parameters },
      }));
    }
    if (input.jsonMode) {
      body['response_format'] = { type: 'json_object' };
    }

    const res = await this.fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 45_000),
    }).catch((err: unknown) => {
      logger.error({ err }, 'OpenAI chat completion request failed');
      throw AppError.unavailable('AI provider is temporarily unreachable.', undefined, err);
    });

    if (!res.ok) {
      logger.warn({ status: res.status }, 'OpenAI chat completion returned non-2xx');
      throw AppError.unavailable(`AI provider error (HTTP ${res.status}).`);
    }

    const json = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const msg = json.choices?.[0]?.message;
    const toolCalls: LlmToolCall[] = (msg?.tool_calls ?? [])
      .filter((tc) => Boolean(tc.id && tc.function?.name))
      .map((tc) => ({
        id: String(tc.id),
        name: String(tc.function?.name),
        rawArguments: String(tc.function?.arguments ?? '{}'),
      }));

    return {
      content: msg?.content ?? null,
      toolCalls,
      usage: {
        promptTokens: json.usage?.prompt_tokens ?? 0,
        completionTokens: json.usage?.completion_tokens ?? 0,
      },
    };
  }
}

export class OpenAiEmbeddingAdapter implements EmbeddingPort {
  constructor(
    private readonly config: OpenAiConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config.apiKey);
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const base = this.config.baseUrl.replace(/\/+$/, '');

    const res = await this.fetchImpl(`${base}/embeddings`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: this.config.model, input: texts }),
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 30_000),
    }).catch((err: unknown) => {
      logger.error({ err }, 'OpenAI embeddings request failed');
      throw AppError.unavailable('AI embedding provider is temporarily unreachable.', undefined, err);
    });

    if (!res.ok) {
      logger.warn({ status: res.status }, 'OpenAI embeddings returned non-2xx');
      throw AppError.unavailable(`AI embedding provider error (HTTP ${res.status}).`);
    }

    const json = (await res.json()) as { data?: Array<{ embedding: number[] }> };
    return (json.data ?? []).map((item) => item.embedding);
  }
}
