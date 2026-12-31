import type { RoleName, Section } from '@vastu/contracts';
import { can } from '@/shared/access/permissions.js';

export const KNOWLEDGE_SOURCE_TYPES = [
  'LEAD',
  'PROPOSAL',
  'PROJECT_POST',
  'DOC_ACTIVITY',
  'TODO',
  'COMPLAINT',
  'WHATSAPP',
] as const;
export type KnowledgeSourceType = (typeof KNOWLEDGE_SOURCE_TYPES)[number];

export const KNOWLEDGE_VISIBILITIES = [
  'CLIENT',
  'TEAM',
  'STAFF_SCOPED',
  'ADMIN_ONLY',
] as const;
export type KnowledgeVisibility = (typeof KNOWLEDGE_VISIBILITIES)[number];

export const SECTION_FOR_KNOWLEDGE_SOURCE: Record<KnowledgeSourceType, Section> = {
  LEAD: 'leads',
  PROPOSAL: 'proposals',
  PROJECT_POST: 'projects',
  DOC_ACTIVITY: 'projects',
  TODO: 'todos',
  COMPLAINT: 'complaints',
  WHATSAPP: 'whatsapp',
};

export interface KnowledgeChunk {
  id: string;
  sourceType: KnowledgeSourceType;
  entityId: string;
  conversationId: string | null;
  subId: string | null;
  projectId: string | null;
  leadId: string | null;
  visibility: KnowledgeVisibility;
  containsMoney: boolean;
  title: string;
  text: string;
  contentHash: string;
  embedding: number[];
  deletedAt: Date | null;
  updatedAt: Date;
}

export interface IndexableDocument {
  sourceType: KnowledgeSourceType;
  entityId: string;
  conversationId?: string | null;
  subId?: string | null;
  projectId?: string | null;
  leadId?: string | null;
  visibility: KnowledgeVisibility;
  containsMoney?: boolean;
  title: string;
  header: string;
  body: string;
}

export interface KnowledgeSearchFilter {
  actorId: string;
  role: RoleName;
  allowMoney: boolean;
  allowedSourceTypes?: KnowledgeSourceType[];
  accessibleProjectIds: string[] | 'ALL';
  accessibleLeadIds: string[] | 'ALL';
  accessibleComplaintIds?: string[] | 'ALL';
  accessibleWhatsappConversationIds?: string[] | 'ALL';
}

export function effectiveAllowedSourceTypes(filter: KnowledgeSearchFilter): KnowledgeSourceType[] {
  const byMatrix = KNOWLEDGE_SOURCE_TYPES.filter((st) =>
    !((filter.role === 'MEASUREMENT' || filter.role === 'DESIGNER') && SECTION_FOR_KNOWLEDGE_SOURCE[st] === 'leads') &&
    can(filter.role, SECTION_FOR_KNOWLEDGE_SOURCE[st], 'VIEW'),
  );
  if (!filter.allowedSourceTypes) return byMatrix;
  const requested = new Set(filter.allowedSourceTypes);
  return byMatrix.filter((st) => requested.has(st));
}

export function chunkHasRequiredAccessMetadata(
  chunk: Pick<
    KnowledgeChunk,
    'sourceType' | 'entityId' | 'conversationId' | 'projectId' | 'leadId'
  >,
): boolean {
  if (!chunk.entityId) return false;
  switch (chunk.sourceType) {
    case 'LEAD':
    case 'PROPOSAL':
      return Boolean(chunk.leadId);
    case 'PROJECT_POST':
      return Boolean(chunk.projectId) && chunk.entityId !== chunk.projectId;
    case 'DOC_ACTIVITY':
    case 'TODO':
    case 'COMPLAINT':
      return Boolean(chunk.projectId);
    case 'WHATSAPP':
      return Boolean(chunk.conversationId) && chunk.entityId !== chunk.conversationId;
  }
}

export type NewKnowledgeChunk = Omit<KnowledgeChunk, 'id' | 'deletedAt' | 'updatedAt'>;

export interface KnowledgeBackfillPage {
  items: IndexableDocument[];
  nextCursor: string | null;
}

export interface KnowledgeBackfillSourcePort {
  fetchPage(
    sourceType: KnowledgeSourceType,
    cursor: string | null,
    limit: number,
  ): Promise<KnowledgeBackfillPage>;
}

export interface KnowledgeRepositoryPort {
  findActiveBySource(
    sourceType: KnowledgeSourceType,
    entityId: string,
  ): Promise<KnowledgeChunk[]>;
  replaceSourceChunks(
    sourceType: KnowledgeSourceType,
    entityId: string,
    chunks: NewKnowledgeChunk[],
  ): Promise<void>;
  softDeleteSource(sourceType: KnowledgeSourceType, entityId: string): Promise<void>;
  softDeleteWhatsappConversation?(conversationId: string): Promise<void>;
  pruneStaleSources(
    sourceType: KnowledgeSourceType,
    activeEntityIds: ReadonlySet<string>,
  ): Promise<number>;
  vectorSearch(
    embedding: number[],
    filter: KnowledgeSearchFilter,
    limit: number,
  ): Promise<KnowledgeChunk[]>;
  keywordSearch(
    query: string,
    filter: KnowledgeSearchFilter,
    limit: number,
  ): Promise<KnowledgeChunk[]>;
}
