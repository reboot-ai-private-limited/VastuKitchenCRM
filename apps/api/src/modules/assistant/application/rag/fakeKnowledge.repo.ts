import {
  chunkHasRequiredAccessMetadata,
  effectiveAllowedSourceTypes,
  type KnowledgeChunk,
  type KnowledgeRepositoryPort,
  type KnowledgeSearchFilter,
  type KnowledgeSourceType,
  type NewKnowledgeChunk,
} from '../../domain/rag.types.js';

export function matchesKnowledgeFilter(c: KnowledgeChunk, filter: KnowledgeSearchFilter): boolean {
  if (c.deletedAt !== null) return false;
  if (!chunkHasRequiredAccessMetadata(c)) return false;
  if (!filter.allowMoney && c.containsMoney) return false;
  if (c.visibility === 'ADMIN_ONLY' && filter.role !== 'ADMIN') return false;

  const allowedTypes = effectiveAllowedSourceTypes(filter);
  if (!allowedTypes.includes(c.sourceType)) return false;

  switch (c.sourceType) {
    case 'LEAD':
    case 'PROPOSAL':
      if (filter.accessibleLeadIds !== 'ALL') {
        if (!c.leadId || !filter.accessibleLeadIds.includes(c.leadId)) return false;
      }
      return true;
    case 'PROJECT_POST':
    case 'DOC_ACTIVITY':
    case 'TODO':
      if (filter.accessibleProjectIds !== 'ALL') {
        if (!c.projectId || !filter.accessibleProjectIds.includes(c.projectId)) return false;
      }
      return true;
    case 'COMPLAINT': {
      const complaintIds =
        filter.accessibleComplaintIds ?? (filter.role === 'ADMIN' ? 'ALL' : []);
      if (complaintIds !== 'ALL' && !complaintIds.includes(c.entityId)) return false;
      return true;
    }
    case 'WHATSAPP': {
      const waIds =
        filter.accessibleWhatsappConversationIds ?? (filter.role === 'ADMIN' ? 'ALL' : []);
      if (waIds !== 'ALL' && (!c.conversationId || !waIds.includes(c.conversationId))) {
        return false;
      }
      return true;
    }
  }
}

function dot(a: number[], b: number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    sum += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return sum;
}

export class FakeKnowledgeRepository implements KnowledgeRepositoryPort {
  chunks: KnowledgeChunk[] = [];
  failVectorSearch: Error | null = null;
  failKeywordSearch: Error | null = null;
  private seq = 1;

  async findActiveBySource(
    sourceType: KnowledgeSourceType,
    entityId: string,
  ): Promise<KnowledgeChunk[]> {
    return this.chunks.filter(
      (c) => c.sourceType === sourceType && c.entityId === entityId && c.deletedAt === null,
    );
  }

  async replaceSourceChunks(
    sourceType: KnowledgeSourceType,
    entityId: string,
    next: NewKnowledgeChunk[],
  ): Promise<void> {
    const now = new Date();
    for (const c of this.chunks) {
      if (c.sourceType === sourceType && c.entityId === entityId && c.deletedAt === null) {
        c.deletedAt = now;
      }
    }
    for (const item of next) {
      this.chunks.push({
        ...item,
        conversationId: item.conversationId ?? null,
        id: `chunk_${this.seq++}`,
        deletedAt: null,
        updatedAt: now,
      });
    }
  }

  async softDeleteSource(sourceType: KnowledgeSourceType, entityId: string): Promise<void> {
    const now = new Date();
    for (const c of this.chunks) {
      if (c.sourceType === sourceType && c.entityId === entityId && c.deletedAt === null) {
        c.deletedAt = now;
      }
    }
  }

  async softDeleteWhatsappConversation(conversationId: string): Promise<void> {
    const now = new Date();
    for (const c of this.chunks) {
      if (
        c.sourceType === 'WHATSAPP' &&
        (c.conversationId === conversationId || c.entityId === conversationId) &&
        c.deletedAt === null
      ) {
        c.deletedAt = now;
      }
    }
  }

  async pruneStaleSources(
    sourceType: KnowledgeSourceType,
    activeEntityIds: ReadonlySet<string>,
  ): Promise<number> {
    const now = new Date();
    let pruned = 0;
    for (const c of this.chunks) {
      if (c.sourceType !== sourceType || c.deletedAt !== null) continue;
      if (!activeEntityIds.has(c.entityId) || !chunkHasRequiredAccessMetadata(c)) {
        c.deletedAt = now;
        pruned += 1;
      }
    }
    return pruned;
  }

  async vectorSearch(
    embedding: number[],
    filter: KnowledgeSearchFilter,
    limit: number,
  ): Promise<KnowledgeChunk[]> {
    if (this.failVectorSearch) throw this.failVectorSearch;
    if (!embedding.length) return [];
    if (effectiveAllowedSourceTypes(filter).length === 0) return [];
    return this.chunks
      .filter((c) => matchesKnowledgeFilter(c, filter) && c.embedding.length > 0)
      .map((c) => ({ c, score: dot(c.embedding, embedding) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => x.c);
  }

  async keywordSearch(
    query: string,
    filter: KnowledgeSearchFilter,
    limit: number,
  ): Promise<KnowledgeChunk[]> {
    if (this.failKeywordSearch) throw this.failKeywordSearch;
    if (effectiveAllowedSourceTypes(filter).length === 0) return [];
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (!terms.length) return [];

    return this.chunks
      .filter((c) => matchesKnowledgeFilter(c, filter))
      .map((c) => {
        const hay = `${c.title} ${c.text}`.toLowerCase();
        const hits = terms.filter((t) => hay.includes(t)).length;
        return { c, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, limit)
      .map((x) => x.c);
  }
}
