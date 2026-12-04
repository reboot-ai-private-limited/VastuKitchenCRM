import mongoose from 'mongoose';
import type {
  IndexableDocument,
  KnowledgeBackfillPage,
  KnowledgeBackfillSourcePort,
  KnowledgeSourceType,
} from '@/modules/assistant/domain/rag.types.js';
import { ComplaintModel } from '@/modules/complaints/infrastructure/complaint.schemas.js';
import { DocFileModel, DocFolderModel } from '@/modules/docs/infrastructure/doc.schemas.js';
import { LeadModel } from '@/modules/leads/infrastructure/lead.schema.js';
import { LeadCallModel } from '@/modules/leads/infrastructure/leadCall.schema.js';
import { LeadVisitModel } from '@/modules/leads/infrastructure/leadVisit.schema.js';
import { ProjectModel } from '@/modules/projects/infrastructure/project.schema.js';
import { ProjectCommentModel } from '@/modules/projects/infrastructure/projectComment.schema.js';
import { ProjectPostModel } from '@/modules/projects/infrastructure/projectPost.schema.js';
import { ProposalModel } from '@/modules/proposals/infrastructure/proposal.schema.js';
import { TodoCommentModel, TodoModel } from '@/modules/todos/infrastructure/todo.schemas.js';
import {
  WhatsappConversationModel,
  WhatsappMessageModel,
} from '@/modules/whatsapp/infrastructure/whatsapp.schemas.js';
import {
  buildComplaintRagDoc,
  buildDocActivityRagDoc,
  buildLeadRagDoc,
  buildProjectPostRagDoc,
  buildProposalRagDoc,
  buildTodoRagDoc,
  buildWhatsappRagDoc,
} from '@/shared/rag/ragDocuments.js';

function cursorClause(cursor: string | null): Record<string, unknown> {
  if (!cursor) return {};
  return { _id: { $gt: new mongoose.Types.ObjectId(cursor) } };
}

async function loadProjectNames(ids: mongoose.Types.ObjectId[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const docs = await ProjectModel.find({ _id: { $in: ids } })
    .select('_id name')
    .lean();
  return new Map(docs.map((d) => [String(d._id), d.name]));
}

export class MongoKnowledgeBackfillSource implements KnowledgeBackfillSourcePort {
  async fetchPage(
    sourceType: KnowledgeSourceType,
    cursor: string | null,
    limit: number,
  ): Promise<KnowledgeBackfillPage> {
    switch (sourceType) {
      case 'LEAD': {
        const rows = await LeadModel.find(cursorClause(cursor))
          .sort({ _id: 1 })
          .limit(limit)
          .lean();
        if (!rows.length) return { items: [], nextCursor: null };
        const leadIds = rows.map((r) => r._id);
        const [calls, visits] = await Promise.all([
          LeadCallModel.find({ leadId: { $in: leadIds }, note: { $ne: null } })
            .sort({ startedAt: 1 })
            .select('leadId note')
            .lean(),
          LeadVisitModel.find({ leadId: { $in: leadIds }, note: { $ne: null } })
            .sort({ at: 1 })
            .select('leadId note')
            .lean(),
        ]);
        const callsByLead = new Map<string, string[]>();
        for (const c of calls) {
          if (!c.note) continue;
          const k = String(c.leadId);
          callsByLead.set(k, [...(callsByLead.get(k) ?? []), c.note]);
        }
        const visitsByLead = new Map<string, string[]>();
        for (const v of visits) {
          if (!v.note) continue;
          const k = String(v.leadId);
          visitsByLead.set(k, [...(visitsByLead.get(k) ?? []), v.note]);
        }
        const items: IndexableDocument[] = rows.map((l) =>
          buildLeadRagDoc({
            id: String(l._id),
            name: l.name,
            phone: l.phone,
            altPhone: l.altPhone,
            city: l.city,
            status: l.status,
            source: l.source,
            productsOfInterest: l.productsOfInterest,
            notes: l.notes,
            nextAction: l.nextAction,
            lostReason: l.lostReason,
            callNotes: callsByLead.get(String(l._id)) ?? [],
            visitNotes: visitsByLead.get(String(l._id)) ?? [],
          }),
        );
        return {
          items,
          nextCursor: rows.length === limit ? String(rows[rows.length - 1]!._id) : null,
        };
      }

      case 'PROPOSAL': {
        const rows = await ProposalModel.find(cursorClause(cursor))
          .sort({ _id: 1 })
          .limit(limit)
          .lean();
        if (!rows.length) return { items: [], nextCursor: null };
        const items: IndexableDocument[] = rows.map((p) =>
          buildProposalRagDoc({
            id: String(p._id),
            leadId: String(p.leadId),
            number: p.number,
            title: p.title,
            kind: p.kind,
            status: p.status,
            customerName: p.customer.name,
            customerPhone: p.customer.phone,
            siteAddress: p.customer.siteAddress,
            quotedAmount: p.quotedAmount,
            total: p.total,
            notes: p.notes,
            terms: p.terms,
            items: p.items,
            fileNames: (p.files ?? []).map((f) => f.name),
          }),
        );
        return {
          items,
          nextCursor: rows.length === limit ? String(rows[rows.length - 1]!._id) : null,
        };
      }

      case 'PROJECT_POST': {
        const rows = await ProjectPostModel.find({
          ...cursorClause(cursor),
          deletedAt: null,
        })
          .sort({ _id: 1 })
          .limit(limit)
          .lean();
        if (!rows.length) return { items: [], nextCursor: null };
        const postIds = rows.map((r) => r._id);
        const [projNames, comments] = await Promise.all([
          loadProjectNames([...new Set(rows.map((r) => r.projectId))]),
          ProjectCommentModel.find({ postId: { $in: postIds }, deletedAt: null })
            .sort({ createdAt: 1 })
            .select('postId text')
            .lean(),
        ]);
        const commentsByPost = new Map<string, string[]>();
        for (const cm of comments) {
          if (!cm.text) continue;
          const k = String(cm.postId);
          commentsByPost.set(k, [...(commentsByPost.get(k) ?? []), cm.text]);
        }
        const items: IndexableDocument[] = rows.map((post) =>
          buildProjectPostRagDoc({
            id: String(post._id),
            projectId: String(post.projectId),
            projectName: projNames.get(String(post.projectId)) ?? null,
            visibility: post.visibility === 'CLIENT' ? 'CLIENT' : 'TEAM',
            kind: post.kind,
            text: post.text,
            imageCount: post.images?.length ?? 0,
            approved: post.approvedAt !== null,
            comments: commentsByPost.get(String(post._id)) ?? [],
          }),
        );
        return {
          items,
          nextCursor: rows.length === limit ? String(rows[rows.length - 1]!._id) : null,
        };
      }

      case 'DOC_ACTIVITY': {
        const rows = await DocFileModel.find({
          ...cursorClause(cursor),
          deletedAt: null,
        })
          .sort({ _id: 1 })
          .limit(limit)
          .lean();
        if (!rows.length) return { items: [], nextCursor: null };
        const folderIds = rows
          .map((r) => r.folderId)
          .filter((id): id is mongoose.Types.ObjectId => id !== null);
        const [projNames, folders] = await Promise.all([
          loadProjectNames([...new Set(rows.map((r) => r.projectId))]),
          folderIds.length
            ? DocFolderModel.find({ _id: { $in: folderIds } }).select('_id name').lean()
            : Promise.resolve([]),
        ]);
        const folderNames = new Map(folders.map((f) => [String(f._id), f.name]));
        const items: IndexableDocument[] = rows.map((f) =>
          buildDocActivityRagDoc({
            id: String(f._id),
            projectId: String(f.projectId),
            projectName: projNames.get(String(f.projectId)) ?? null,
            folderName: f.folderId ? (folderNames.get(String(f.folderId)) ?? null) : null,
            name: f.name,
            originalName: f.originalName,
            kind: f.kind,
            format: f.format,
            visibility: f.visibility === 'CLIENT' ? 'CLIENT' : 'TEAM',
          }),
        );
        return {
          items,
          nextCursor: rows.length === limit ? String(rows[rows.length - 1]!._id) : null,
        };
      }

      case 'TODO': {
        const rows = await TodoModel.find({
          ...cursorClause(cursor),
          deletedAt: null,
        })
          .sort({ _id: 1 })
          .limit(limit)
          .lean();
        if (!rows.length) return { items: [], nextCursor: null };
        const todoIds = rows.map((r) => r._id);
        const [projNames, comments] = await Promise.all([
          loadProjectNames([...new Set(rows.map((r) => r.projectId))]),
          TodoCommentModel.find({ todoId: { $in: todoIds }, deletedAt: null })
            .sort({ createdAt: 1 })
            .select('todoId text')
            .lean(),
        ]);
        const commentsByTodo = new Map<string, string[]>();
        for (const cm of comments) {
          if (!cm.text) continue;
          const k = String(cm.todoId);
          commentsByTodo.set(k, [...(commentsByTodo.get(k) ?? []), cm.text]);
        }
        const items: IndexableDocument[] = rows.map((t) =>
          buildTodoRagDoc({
            id: String(t._id),
            projectId: String(t.projectId),
            projectName: projNames.get(String(t.projectId)) ?? null,
            title: t.title,
            notes: t.notes,
            dueOn: t.dueOn,
            completed: t.completedAt !== null,
            comments: commentsByTodo.get(String(t._id)) ?? [],
          }),
        );
        return {
          items,
          nextCursor: rows.length === limit ? String(rows[rows.length - 1]!._id) : null,
        };
      }

      case 'COMPLAINT': {
        const rows = await ComplaintModel.find(cursorClause(cursor))
          .sort({ _id: 1 })
          .limit(limit)
          .lean();
        if (!rows.length) return { items: [], nextCursor: null };
        const projNames = await loadProjectNames([...new Set(rows.map((r) => r.projectId))]);
        const items: IndexableDocument[] = rows.map((c) =>
          buildComplaintRagDoc({
            id: String(c._id),
            projectId: String(c.projectId),
            projectName: projNames.get(String(c.projectId)) ?? null,
            status: c.status,
            description: c.description,
            resolutionNote: c.resolutionNote,
            comments: (c.comments ?? []).map((cm) => cm.text ?? '').filter(Boolean),
          }),
        );
        return {
          items,
          nextCursor: rows.length === limit ? String(rows[rows.length - 1]!._id) : null,
        };
      }

      case 'WHATSAPP': {
        const rows = await WhatsappMessageModel.find({
          ...cursorClause(cursor),
          status: { $ne: 'failed' },
        })
          .sort({ _id: 1 })
          .limit(limit)
          .lean();
        if (!rows.length) return { items: [], nextCursor: null };
        const convIds = [...new Set(rows.map((r) => r.conversationId))];
        const convs = await WhatsappConversationModel.find({ _id: { $in: convIds } })
          .select('_id customerName customerPhone customerAddress')
          .lean();
        const convLabelById = new Map(
          convs.map((c) => [
            String(c._id),
            c.customerName ?? c.customerPhone ?? c.customerAddress,
          ]),
        );

        const items: IndexableDocument[] = [];
        for (const m of rows) {
          const doc = buildWhatsappRagDoc({
            messageId: String(m._id),
            conversationId: String(m.conversationId),
            direction: m.direction,
            type: m.type,
            text: m.text,
            status: m.status,
            customerLabel: convLabelById.get(String(m.conversationId)) ?? null,
            templateName: m.templateName ?? null,
            mediaFilename: m.mediaMeta?.filename ?? null,
          });
          if (doc) items.push(doc);
        }
        return {
          items,
          nextCursor: rows.length === limit ? String(rows[rows.length - 1]!._id) : null,
        };
      }
    }
  }
}
