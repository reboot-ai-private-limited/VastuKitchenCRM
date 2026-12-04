export interface LlmToolCall {
  id: string;
  name: string;
  rawArguments: string;
}

export type LlmMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; toolCalls?: LlmToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string };

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmCompletionInput {
  messages: LlmMessage[];
  task?: 'summary' | 'json_repair';
  tools?: LlmToolDefinition[];
  jsonMode?: boolean;
  temperature?: number;
}

export interface LlmCompletionResult {
  content: string | null;
  toolCalls: LlmToolCall[];
  usage: {
    promptTokens: number;
    completionTokens: number;
  };
}

export interface LlmPort {
  isConfigured(): boolean;
  complete(input: LlmCompletionInput): Promise<LlmCompletionResult>;
}

export interface EmbeddingPort {
  isConfigured(): boolean;
  embed(texts: string[]): Promise<number[][]>;
}
