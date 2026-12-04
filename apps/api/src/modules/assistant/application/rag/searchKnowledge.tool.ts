import { z } from 'zod';
import type { AssistantCitationDto } from '@vastu/contracts';
import type { AiActor } from '../../domain/assistant.entities.js';
import type { EmbeddingPort } from '../../domain/llm.port.js';
import type {
  KnowledgeChunk,
  KnowledgeRepositoryPort,
  KnowledgeSearchFilter,
} from '../../domain/rag.types.js';
import type { ToolRegistry } from '../services/toolRegistry.js';
import { mergeWithRrf } from './rrf.js';

export function citationForChunk(c: KnowledgeChunk): AssistantCitationDto {
  switch (c.sourceType) {
    case 'LEAD':
      return { kind: 'LEAD', id: c.entityId, label: c.title };
    case 'PROPOSAL':
      return { kind: 'PROPOSAL', id: c.entityId, label: c.title };
    case 'PROJECT_POST':
      return {
        kind: 'POST',
        id: c.projectId ?? c.entityId,
        subId: c.subId ?? c.entityId,
        label: c.title,
      };
    case 'DOC_ACTIVITY':
      return {
        kind: 'DOC',
        id: c.projectId ?? c.entityId,
        subId: c.entityId,
        label: c.title,
      };
    case 'TODO':
      return {
        kind: 'TODO',
        id: c.projectId ?? c.entityId,
        ...(c.projectId ? { subId: c.entityId } : {}),
        label: c.title,
      };
    case 'COMPLAINT':
      return { kind: 'COMPLAINT', id: c.entityId, label: c.title };
    case 'WHATSAPP':
      return {
        kind: 'WHATSAPP',
        id: c.conversationId ?? c.entityId,
        subId: c.entityId,
        label: c.title,
      };
  }
}

const searchArgsSchema = z
  .object({
    query: z.string().trim().min(1).max(400),
  })
  .strict();

export function registerSearchKnowledgeTool(
  registry: ToolRegistry,
  deps: {
    knowledgeRepo: KnowledgeRepositoryPort;
    embeddings: EmbeddingPort;
    resolveAcl: (actor: AiActor) => Promise<KnowledgeSearchFilter>;
  },
): void {
  registry.register({
    name: 'crm_search_knowledge',
    description:
      'Hybrid semantic + keyword search across CRM notes, proposals, project feed posts, shared file activity, complaints, to-dos, and WhatsApp messages.',
    section: null,
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Standalone search query (names, VK proposal codes, materials, topics).',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    schema: searchArgsSchema,
    execute: async (args, ctx) => {
      const filter = await deps.resolveAcl(ctx.actor);
      const queryVecPromise = deps.embeddings.isConfigured()
        ? deps.embeddings.embed([args.query]).then((v) => v[0] ?? [])
        : Promise.resolve([] as number[]);

      const [queryVec, keywordHits] = await Promise.all([
        queryVecPromise,
        deps.knowledgeRepo.keywordSearch(args.query, filter, 20),
      ]);

      const vectorHits = queryVec.length
        ? await deps.knowledgeRepo.vectorSearch(queryVec, filter, 20)
        : [];

      const topChunks = mergeWithRrf(vectorHits, keywordHits, 60, 8);
      const verifiedRefs = topChunks.map(citationForChunk);

      return {
        summary: `Searched CRM knowledge for "${args.query}" (${topChunks.length} matches)`,
        data: {
          chunks: topChunks.map((c, idx) => ({
            chunkId: c.id,
            sourceType: c.sourceType,
            entityId: c.entityId,
            ...(c.conversationId ? { conversationId: c.conversationId } : {}),
            title: c.title,
            text: c.text,
            ref: verifiedRefs[idx]!,
          })),
        },
        verifiedRefs,
        retrievedChunkIds: topChunks.map((c) => c.id),
      };
    },
  });
}
