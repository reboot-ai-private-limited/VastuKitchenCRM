import { AppError } from '@/shared/errors/AppError.js';
import { logger } from '@/shared/logging/logger.js';
import type { EmbeddingPort } from '../../domain/llm.port.js';
import {
  KNOWLEDGE_SOURCE_TYPES,
  chunkHasRequiredAccessMetadata,
  type IndexableDocument,
  type KnowledgeBackfillSourcePort,
  type KnowledgeChunk,
  type KnowledgeRepositoryPort,
  type KnowledgeSourceType,
  type NewKnowledgeChunk,
} from '../../domain/rag.types.js';
import { chunkDocument, looksLikeOtpText } from './chunker.js';

export interface ReindexFailure {
  sourceType: KnowledgeSourceType;
  entityId: string;
  message: string;
}

export interface ReindexSummary {
  indexed: number;
  skippedUnchanged: number;
  pruned: number;
  failed: number;
  failures: ReindexFailure[];
}

function sameChunkMetadata(existing: KnowledgeChunk, doc: IndexableDocument, containsMoney: boolean): boolean {
  return (
    existing.conversationId === (doc.conversationId ?? null) &&
    existing.subId === (doc.subId ?? null) &&
    existing.projectId === (doc.projectId ?? null) &&
    existing.leadId === (doc.leadId ?? null) &&
    existing.visibility === doc.visibility &&
    existing.containsMoney === containsMoney &&
    existing.title === doc.title
  );
}

export class KnowledgeIndexerService {
  constructor(
    private readonly repo: KnowledgeRepositoryPort,
    private readonly embeddings: EmbeddingPort,
  ) {}

  async indexDocument(
    doc: IndexableDocument,
  ): Promise<{ indexed: number; skippedUnchanged: number }> {
    if (
      !chunkHasRequiredAccessMetadata({
        sourceType: doc.sourceType,
        entityId: doc.entityId,
        conversationId: doc.conversationId ?? null,
        projectId: doc.projectId ?? null,
        leadId: doc.leadId ?? null,
      })
    ) {
      throw AppError.badRequest(
        `Missing required access metadata for ${doc.sourceType}:${doc.entityId}`,
      );
    }

    if (looksLikeOtpText(doc.body)) {
      await this.repo.softDeleteSource(doc.sourceType, doc.entityId);
      return { indexed: 0, skippedUnchanged: 0 };
    }

    const segments = chunkDocument({
      header: doc.header,
      body: doc.body,
      ...(doc.containsMoney !== undefined ? { containsMoney: doc.containsMoney } : {}),
    });

    if (segments.length === 0) {
      await this.repo.softDeleteSource(doc.sourceType, doc.entityId);
      return { indexed: 0, skippedUnchanged: 0 };
    }

    const existing = await this.repo.findActiveBySource(doc.sourceType, doc.entityId);
    const contentMatches =
      existing.length === segments.length &&
      existing.every((e, idx) => e.contentHash === segments[idx]?.contentHash);

    if (
      contentMatches &&
      existing.every((e, idx) => sameChunkMetadata(e, doc, segments[idx]!.containsMoney)) &&
      (!this.embeddings.isConfigured() || existing.every((e) => e.embedding.length > 0))
    ) {
      return { indexed: 0, skippedUnchanged: segments.length };
    }

    const canReuseVectors =
      contentMatches &&
      (!this.embeddings.isConfigured() || existing.every((e) => e.embedding.length > 0));

    const vectors = canReuseVectors
      ? existing.map((e) => e.embedding)
      : this.embeddings.isConfigured()
        ? await this.embeddings.embed(segments.map((s) => s.text))
        : segments.map(() => [] as number[]);

    const newChunks: NewKnowledgeChunk[] = segments.map((s, idx) => ({
      sourceType: doc.sourceType,
      entityId: doc.entityId,
      conversationId: doc.conversationId ?? null,
      subId: doc.subId ?? null,
      projectId: doc.projectId ?? null,
      leadId: doc.leadId ?? null,
      visibility: doc.visibility,
      containsMoney: s.containsMoney,
      title: doc.title,
      text: s.text,
      contentHash: s.contentHash,
      embedding: vectors[idx] ?? [],
    }));

    await this.repo.replaceSourceChunks(doc.sourceType, doc.entityId, newChunks);
    return { indexed: newChunks.length, skippedUnchanged: 0 };
  }

  async removeDocument(sourceType: KnowledgeSourceType, entityId: string): Promise<void> {
    await this.repo.softDeleteSource(sourceType, entityId);
  }

  async reindexAll(
    source: KnowledgeBackfillSourcePort,
    opts: { batchSize?: number; sourceTypes?: readonly KnowledgeSourceType[] } = {},
  ): Promise<ReindexSummary> {
    const batchSize = Math.max(1, Math.min(opts.batchSize ?? 200, 1000));
    const types = opts.sourceTypes ?? KNOWLEDGE_SOURCE_TYPES;

    let indexed = 0;
    let skippedUnchanged = 0;
    let pruned = 0;
    const failures: ReindexFailure[] = [];

    for (const sourceType of types) {
      const seenEntityIds = new Set<string>();
      let cursor: string | null = null;
      let sourceScanComplete = true;

      while (true) {
        let page;
        try {
          page = await source.fetchPage(sourceType, cursor, batchSize);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          logger.error({ sourceType, cursor, err: message }, 'Knowledge backfill page fetch failed');
          failures.push({ sourceType, entityId: cursor ?? '*', message });
          sourceScanComplete = false;
          break;
        }

        for (const doc of page.items) {
          const isOtp = looksLikeOtpText(doc.body);
          if (!isOtp && doc.body.trim().length > 0) {
            seenEntityIds.add(doc.entityId);
          }
          try {
            const r = await this.indexDocument(doc);
            indexed += r.indexed;
            skippedUnchanged += r.skippedUnchanged;
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            logger.error(
              { sourceType: doc.sourceType, entityId: doc.entityId, err: message },
              'Knowledge document indexing failed during backfill',
            );
            failures.push({ sourceType: doc.sourceType, entityId: doc.entityId, message });
          }
        }

        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }

      if (sourceScanComplete) {
        pruned += await this.repo.pruneStaleSources(sourceType, seenEntityIds);
      }
    }

    return {
      indexed,
      skippedUnchanged,
      pruned,
      failed: failures.length,
      failures,
    };
  }
}
