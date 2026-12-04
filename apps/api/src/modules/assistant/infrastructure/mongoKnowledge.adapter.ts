import type mongoose from 'mongoose';
import { AppError } from '@/shared/errors/AppError.js';
import { logger } from '@/shared/logging/logger.js';
import {
  effectiveAllowedSourceTypes,
  type KnowledgeChunk,
  type KnowledgeRepositoryPort,
  type KnowledgeSearchFilter,
  type KnowledgeSourceType,
  type NewKnowledgeChunk,
} from '../domain/rag.types.js';
import { AiKnowledgeChunkModel, type AiKnowledgeChunkDoc } from './knowledgeChunk.schema.js';

function toChunk(doc: AiKnowledgeChunkDoc & { _id: mongoose.Types.ObjectId }): KnowledgeChunk {
  return {
    id: doc._id.toHexString(),
    sourceType: doc.sourceType,
    entityId: doc.entityId,
    conversationId: doc.conversationId ?? null,
    subId: doc.subId,
    projectId: doc.projectId,
    leadId: doc.leadId,
    visibility: doc.visibility,
    containsMoney: doc.containsMoney,
    title: doc.title,
    text: doc.text,
    contentHash: doc.contentHash,
    embedding: doc.embedding,
    deletedAt: doc.deletedAt,
    updatedAt: doc.updatedAt,
  };
}

function buildSourceBranches(
  filter: KnowledgeSearchFilter,
  allowExpr: boolean,
): Array<Record<string, unknown>> {
  const allowed = new Set(effectiveAllowedSourceTypes(filter));
  const branches: Array<Record<string, unknown>> = [];

  const leadTypes = (['LEAD', 'PROPOSAL'] as const).filter((t) => allowed.has(t));
  if (leadTypes.length > 0) {
    if (filter.accessibleLeadIds === 'ALL') {
      branches.push({
        sourceType: leadTypes.length === 1 ? leadTypes[0] : { $in: leadTypes },
        leadId: { $ne: null },
      });
    } else if (filter.accessibleLeadIds.length > 0) {
      branches.push({
        sourceType: leadTypes.length === 1 ? leadTypes[0] : { $in: leadTypes },
        leadId: { $in: filter.accessibleLeadIds },
      });
    }
  }

  if (allowed.has('PROJECT_POST')) {
    if (filter.accessibleProjectIds === 'ALL') {
      branches.push({
        sourceType: 'PROJECT_POST',
        projectId: { $ne: null },
        ...(allowExpr ? { $expr: { $ne: ['$entityId', '$projectId'] } } : {}),
      });
    } else if (filter.accessibleProjectIds.length > 0) {
      branches.push({
        sourceType: 'PROJECT_POST',
        projectId: { $in: filter.accessibleProjectIds },
        ...(allowExpr ? { $expr: { $ne: ['$entityId', '$projectId'] } } : {}),
      });
    }
  }

  const otherProjectTypes = (['DOC_ACTIVITY', 'TODO'] as const).filter((t) => allowed.has(t));
  if (otherProjectTypes.length > 0) {
    if (filter.accessibleProjectIds === 'ALL') {
      branches.push({
        sourceType:
          otherProjectTypes.length === 1 ? otherProjectTypes[0] : { $in: otherProjectTypes },
        projectId: { $ne: null },
      });
    } else if (filter.accessibleProjectIds.length > 0) {
      branches.push({
        sourceType:
          otherProjectTypes.length === 1 ? otherProjectTypes[0] : { $in: otherProjectTypes },
        projectId: { $in: filter.accessibleProjectIds },
      });
    }
  }

  if (allowed.has('COMPLAINT')) {
    const complaintIds =
      filter.accessibleComplaintIds ?? (filter.role === 'ADMIN' ? 'ALL' : []);
    if (complaintIds === 'ALL') {
      branches.push({ sourceType: 'COMPLAINT', projectId: { $ne: null } });
    } else if (complaintIds.length > 0) {
      branches.push({
        sourceType: 'COMPLAINT',
        projectId: { $ne: null },
        entityId: { $in: complaintIds },
      });
    }
  }

  if (allowed.has('WHATSAPP')) {
    const waIds =
      filter.accessibleWhatsappConversationIds ?? (filter.role === 'ADMIN' ? 'ALL' : []);
    if (waIds === 'ALL') {
      branches.push({
        sourceType: 'WHATSAPP',
        conversationId: { $ne: null },
        ...(allowExpr ? { $expr: { $ne: ['$entityId', '$conversationId'] } } : {}),
      });
    } else if (waIds.length > 0) {
      branches.push({
        sourceType: 'WHATSAPP',
        conversationId: { $in: waIds },
        ...(allowExpr ? { $expr: { $ne: ['$entityId', '$conversationId'] } } : {}),
      });
    }
  }

  return branches;
}

/**
 * Builds MQL access clause:
 * - `allowExpr: false` produces the `$vectorSearch.filter`-compatible MQL subset (no `$expr`).
 * - `allowExpr: true` produces the full post-stage `$match` verification including legacy-chunk `$expr` guards.
 * Returns `null` when the caller has zero accessible source branches (short-circuit to `[]`).
 */
export function buildMongoAclClause(
  filter: KnowledgeSearchFilter,
  opts: { allowExpr?: boolean } = {},
): Record<string, unknown> | null {
  const branches = buildSourceBranches(filter, opts.allowExpr ?? true);
  if (branches.length === 0) return null;

  const and: Array<Record<string, unknown>> = [{ deletedAt: null }];
  if (!filter.allowMoney) {
    and.push({ containsMoney: false });
  }
  if (filter.role !== 'ADMIN') {
    and.push({ visibility: { $ne: 'ADMIN_ONLY' } });
  }
  and.push(branches.length === 1 ? branches[0]! : { $or: branches });

  return { $and: and };
}

export function buildAtlasSearchCompound(
  query: string,
  filter: KnowledgeSearchFilter,
): Record<string, unknown> | null {
  const branches = buildSourceBranches(filter, false);
  if (branches.length === 0) return null;

  const activeSourceTypes = [
    ...new Set(
      branches.flatMap((b) => {
        const st = b['sourceType'];
        if (typeof st === 'string') return [st];
        if (st && typeof st === 'object' && '$in' in st && Array.isArray(st.$in)) {
          return st.$in as string[];
        }
        return [];
      }),
    ),
  ];

  const filterClauses: Array<Record<string, unknown>> = [
    {
      compound: {
        should: activeSourceTypes.map((st) => ({
          phrase: { path: 'sourceType', query: st },
        })),
        minimumShouldMatch: 1,
      },
    },
  ];
  if (!filter.allowMoney) {
    filterClauses.push({ equals: { path: 'containsMoney', value: false } });
  }

  const mustNot: Array<Record<string, unknown>> = [];
  if (filter.role !== 'ADMIN') {
    mustNot.push({ phrase: { path: 'visibility', query: 'ADMIN_ONLY' } });
  }

  return {
    must: [{ text: { query, path: ['title', 'text'] } }],
    filter: filterClauses,
    ...(mustNot.length > 0 ? { mustNot } : {}),
  };
}

export class MongoKnowledgeAdapter implements KnowledgeRepositoryPort {
  async findActiveBySource(
    sourceType: KnowledgeSourceType,
    entityId: string,
  ): Promise<KnowledgeChunk[]> {
    const docs = await AiKnowledgeChunkModel.find({
      sourceType,
      entityId,
      deletedAt: null,
    })
      .sort({ _id: 1 })
      .lean();
    return docs.map(toChunk);
  }

  async replaceSourceChunks(
    sourceType: KnowledgeSourceType,
    entityId: string,
    chunks: NewKnowledgeChunk[],
  ): Promise<void> {
    await AiKnowledgeChunkModel.updateMany(
      { sourceType, entityId, deletedAt: null },
      { $set: { deletedAt: new Date() } },
    );
    if (chunks.length > 0) {
      await AiKnowledgeChunkModel.insertMany(
        chunks.map((c) => ({ ...c, conversationId: c.conversationId ?? null, deletedAt: null })),
      );
    }
  }

  async softDeleteSource(sourceType: KnowledgeSourceType, entityId: string): Promise<void> {
    await AiKnowledgeChunkModel.updateMany(
      { sourceType, entityId, deletedAt: null },
      { $set: { deletedAt: new Date() } },
    );
  }

  async softDeleteWhatsappConversation(conversationId: string): Promise<void> {
    await AiKnowledgeChunkModel.updateMany(
      {
        sourceType: 'WHATSAPP',
        $or: [{ conversationId }, { entityId: conversationId }],
        deletedAt: null,
      },
      { $set: { deletedAt: new Date() } },
    );
  }

  async pruneStaleSources(
    sourceType: KnowledgeSourceType,
    activeEntityIds: ReadonlySet<string>,
  ): Promise<number> {
    const legacyMissingMeta: Record<string, unknown> =
      sourceType === 'LEAD' || sourceType === 'PROPOSAL'
        ? { leadId: null }
        : sourceType === 'WHATSAPP'
          ? {
              $or: [
                { conversationId: null },
                { $expr: { $eq: ['$entityId', '$conversationId'] } },
              ],
            }
          : sourceType === 'PROJECT_POST'
            ? {
                $or: [{ projectId: null }, { $expr: { $eq: ['$entityId', '$projectId'] } }],
              }
            : { projectId: null };

    const ids = [...activeEntityIds];
    const staleFilter =
      ids.length === 0
        ? { sourceType, deletedAt: null }
        : {
            sourceType,
            deletedAt: null,
            $or: [{ entityId: { $nin: ids } }, legacyMissingMeta],
          };

    const res = await AiKnowledgeChunkModel.updateMany(staleFilter, {
      $set: { deletedAt: new Date() },
    });
    return res.modifiedCount;
  }

  async vectorSearch(
    embedding: number[],
    filter: KnowledgeSearchFilter,
    limit: number,
  ): Promise<KnowledgeChunk[]> {
    if (!embedding.length) return [];
    const vectorFilter = buildMongoAclClause(filter, { allowExpr: false });
    const postMatch = buildMongoAclClause(filter, { allowExpr: true });
    if (!vectorFilter || !postMatch) return [];

    try {
      const docs = await AiKnowledgeChunkModel.aggregate<
        AiKnowledgeChunkDoc & { _id: mongoose.Types.ObjectId }
      >([
        {
          $vectorSearch: {
            index: 'ai_knowledge_vector_index',
            path: 'embedding',
            queryVector: embedding,
            numCandidates: Math.max(limit * 4, 60),
            limit: limit * 2,
            filter: vectorFilter,
          },
        },
        { $match: postMatch },
        { $limit: limit },
      ]);
      return docs.map(toChunk);
    } catch (err) {
      logger.error(
        { index: 'ai_knowledge_vector_index', err: String(err) },
        'Atlas vector search index query failed',
      );
      throw AppError.unavailable('Knowledge vector search index is unavailable or misconfigured.', {
        code: 'SEARCH_INDEX_FAILED',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async keywordSearch(
    query: string,
    filter: KnowledgeSearchFilter,
    limit: number,
  ): Promise<KnowledgeChunk[]> {
    const compound = buildAtlasSearchCompound(query, filter);
    const postMatch = buildMongoAclClause(filter, { allowExpr: true });
    if (!compound || !postMatch) return [];
    if (!query.trim()) return [];

    try {
      const docs = await AiKnowledgeChunkModel.aggregate<
        AiKnowledgeChunkDoc & { _id: mongoose.Types.ObjectId }
      >([
        {
          $search: {
            index: 'ai_knowledge_search_index',
            compound,
          },
        },
        { $match: postMatch },
        { $limit: limit },
      ]);
      return docs.map(toChunk);
    } catch (err) {
      logger.error(
        { index: 'ai_knowledge_search_index', err: String(err) },
        'Atlas keyword search index query failed',
      );
      throw AppError.unavailable(
        'Knowledge keyword search index is unavailable or misconfigured.',
        {
          code: 'SEARCH_INDEX_FAILED',
          detail: err instanceof Error ? err.message : String(err),
        },
      );
    }
  }
}
