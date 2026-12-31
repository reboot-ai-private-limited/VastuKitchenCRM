import type { ProposalKind } from '@vastu/contracts';
import { Types, isValidObjectId, type HydratedDocument } from 'mongoose';
import {
  templateOrDefault,
  type NewProposal,
  type Proposal,
  type ProposalPatch,
  type WhatsappSend,
} from '../domain/proposal.entity.js';
import type {
  ProposalListFilter,
  ProposalRepositoryPort,
  ReminderWindow,
} from '../domain/proposal.repository.port.js';
import { ProposalModel, type ProposalDoc } from './proposal.schema.js';

export function toEntity(doc: HydratedDocument<ProposalDoc>): Proposal {
  return {
    id: doc.id as string,
    number: doc.number,
    // Documents from before the two kinds existed are all brochures.
    kind: doc.kind ?? 'BROCHURE',
    leadId: doc.leadId.toString(),
    status: doc.status,
    customer: {
      name: doc.customer.name,
      phone: doc.customer.phone,
      city: doc.customer.city,
      siteAddress: doc.customer.siteAddress,
    },
    title: doc.title,
    items: doc.items.map((i) => ({
      title: i.title,
      description: i.description,
      quantity: i.quantity,
      unit: i.unit ?? 'nos',
      unitPrice: i.unitPrice,
      lineTotal: i.lineTotal,
    })),
    subtotal: doc.subtotal,
    discount: doc.discount,
    gstPercent: doc.gstPercent ?? 0,
    taxAmount: doc.taxAmount ?? 0,
    total: doc.total,
    quotedAmount: doc.quotedAmount ?? null,
    files: (doc.files ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      kind: f.kind,
      publicId: f.publicId,
      format: f.format ?? null,
      bytes: f.bytes ?? null,
      ...(f.previewId && {previewId:f.previewId}),
      resourceType: f.resourceType ?? null,
      byId: f.byId,
      at: f.at,
    })),
    cubicle: doc.cubicle ?? null,
    productTypes: [...(doc.productTypes ?? [])],
    convertedAt: doc.convertedAt ?? null,
    notes: doc.notes,
    terms: doc.terms,
    ...templateOrDefault(doc.templateKey, doc.template),
    validUntil: doc.validUntil,
    token: doc.token,
    sentAt: doc.sentAt,
    sentById: doc.sentById ? doc.sentById.toString() : null,
    whatsappSends: (doc.whatsappSends ?? []).map((w) => ({
      to: w.to,
      at: w.at,
      byId: w.byId ? w.byId.toString() : null,
      messageId: w.messageId,
      requestId: w.requestId ?? null,
    })),
    firstSeenAt: doc.firstSeenAt,
    lastSeenAt: doc.lastSeenAt,
    seenCount: doc.seenCount,
    ...(doc.activeSeconds != null ? { activeSeconds: doc.activeSeconds } : {}),
    createdById: doc.createdById.toString(),
    createdAt: doc.createdAt,
  };
}

export class MongoProposalRepository implements ProposalRepositoryPort {
  async create(proposal: NewProposal): Promise<Proposal> {
    return toEntity(await ProposalModel.create(proposal));
  }

  async findById(id: string): Promise<Proposal | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await ProposalModel.findById(id);
    return doc ? toEntity(doc) : null;
  }

  async findByToken(token: string): Promise<Proposal | null> {
    const doc = await ProposalModel.findOne({ token });
    return doc ? toEntity(doc) : null;
  }

  async setFiles(id: string, files: Proposal['files']): Promise<Proposal | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await ProposalModel.findOneAndUpdate(
      { _id: id },
      { $set: { files } },
      { new: true },
    );
    return doc ? toEntity(doc) : null;
  }

  async setTypes(id: string, productTypes: string[]): Promise<Proposal | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await ProposalModel.findOneAndUpdate(
      { _id: id },
      { $set: { productTypes } },
      { new: true },
    );
    return doc ? toEntity(doc) : null;
  }

  async markConverted(leadId: string, at: Date): Promise<void> {
    if (!isValidObjectId(leadId)) return;
    const latest = await ProposalModel.findOne({
      leadId,
      kind: 'FILES',
      status: 'SENT',
      sentAt: { $lte: at },
    }).sort({ sentAt: -1 });
    if (!latest || latest.convertedAt) return;
    await ProposalModel.updateOne({ _id: latest._id }, { $set: { convertedAt: at } });
  }

  async unmarkConverted(leadId: string): Promise<void> {
    if (!isValidObjectId(leadId)) return;
    const last = await ProposalModel.findOne({ leadId, convertedAt: { $ne: null } }).sort({
      convertedAt: -1,
    });
    // One win can have converted several (one per project), all at the same moment.
    if (last) await ProposalModel.updateMany({ leadId, convertedAt: last.convertedAt }, { $set: { convertedAt: null } });
  }

  async findSentForWin(leadId: string, at: Date): Promise<Proposal[]> {
    if (!isValidObjectId(leadId)) return [];
    const previous = await ProposalModel.findOne({ leadId, convertedAt: { $lt: at } }).sort({
      convertedAt: -1,
    });
    const docs = await ProposalModel.find({
      leadId,
      kind: 'FILES',
      status: 'SENT',
      sentAt: { $lte: at, ...(previous ? { $gt: previous.convertedAt } : {}) },
    }).sort({ sentAt: -1 });
    return docs.map(toEntity);
  }

  async markConvertedIds(ids: string[], at: Date): Promise<void> {
    const valid = ids.filter((id) => isValidObjectId(id));
    if (valid.length > 0)
      await ProposalModel.updateMany({ _id: { $in: valid } }, { $set: { convertedAt: at } });
  }

  async updateDraft(id: string, patch: ProposalPatch): Promise<Proposal | null> {
    if (!isValidObjectId(id)) return null;
    // `status: 'DRAFT'` in the filter makes "still a draft" part of the write itself.
    const doc = await ProposalModel.findOneAndUpdate(
      { _id: id, status: 'DRAFT' },
      { $set: patch },
      { new: true },
    );
    return doc ? toEntity(doc) : null;
  }

  async deleteById(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const res = await ProposalModel.deleteOne({ _id: id });
    return res.deletedCount === 1;
  }

  async markSent(id: string, sentAt: Date, sentById: string): Promise<Proposal | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await ProposalModel.findOneAndUpdate(
      { _id: id, status: 'DRAFT' },
      { $set: { status: 'SENT', sentAt, sentById } },
      { new: true },
    );
    return doc ? toEntity(doc) : null;
  }

  async recordWhatsappSend(id: string, send: WhatsappSend): Promise<Proposal | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await ProposalModel.findByIdAndUpdate(
      id,
      {
        $push: {
          whatsappSends: {
            to: send.to,
            at: send.at,
            byId: send.byId ? new Types.ObjectId(send.byId) : null,
            messageId: send.messageId,
          },
        },
      },
      { new: true },
    );
    return doc ? toEntity(doc) : null;
  }

  async addActiveSeconds(token: string, seconds: number) {
    await ProposalModel.updateOne(
      { token, kind: 'BROCHURE', status: 'SENT', seenCount: { $gt: 0 } },
      { $inc: { activeSeconds: seconds } },
    );
  }

  async recordSeen(
    token: string,
    at: Date,
  ): Promise<{ proposal: Proposal; first: boolean } | null> {
    // Step 1: only the request that finds `firstSeenAt` still empty can claim "first".
    const firstClaim = await ProposalModel.findOneAndUpdate(
      { token, status: 'SENT', firstSeenAt: null },
      { $set: { firstSeenAt: at, lastSeenAt: at }, $inc: { seenCount: 1 } },
      { new: true },
    );
    if (firstClaim) return { proposal: toEntity(firstClaim), first: true };

    // Step 2: any later view.
    const later = await ProposalModel.findOneAndUpdate(
      { token, status: 'SENT' },
      { $set: { lastSeenAt: at }, $inc: { seenCount: 1 } },
      { new: true },
    );
    return later ? { proposal: toEntity(later), first: false } : null;
  }

  async findUnseenSent(q: ReminderWindow): Promise<Proposal[]> {
    const docs = await ProposalModel.find({
      status: 'SENT',
      firstSeenAt: null,
      sentAt: { $lt: q.before, $gt: q.after },
    })
      .sort({ sentAt: 1 })
      .limit(q.limit);
    return docs.map(toEntity);
  }

  async findSeen(q: ReminderWindow): Promise<Proposal[]> {
    const docs = await ProposalModel.find({
      status: 'SENT',
      firstSeenAt: { $lt: q.before, $gt: q.after },
    })
      .sort({ firstSeenAt: 1 })
      .limit(q.limit);
    return docs.map(toEntity);
  }

  async findLatestSentByLead(leadId: string, kind?: ProposalKind): Promise<Proposal | null> {
    if (!isValidObjectId(leadId)) return null;
    const doc = await ProposalModel.findOne({
      leadId,
      status: 'SENT',
      ...(kind === 'FILES' ? { kind: 'FILES' } : {}),
    }).sort({ sentAt: -1 });
    return doc ? toEntity(doc) : null;
  }

  async list(filter: ProposalListFilter): Promise<{ items: Proposal[]; total: number }> {
    const query: Record<string, unknown> = {};
    if (filter.leadId) {
      if (!isValidObjectId(filter.leadId)) return { items: [], total: 0 };
      query['leadId'] = filter.leadId;
    }
    if (filter.status) query['status'] = filter.status;
    if (filter.createdById) query['createdById'] = filter.createdById;
    if (filter.kind === 'FILES') query['kind'] = 'FILES';
    else if (filter.kind === 'BROCHURE') query['kind'] = { $ne: 'FILES' };

    if (filter.type) query['productTypes'] = filter.type;
    if (filter.converted) query['convertedAt'] = { $ne: null };
    if (filter.dateFrom || filter.dateBefore) {
      const field = filter.converted ? 'convertedAt' : 'createdAt';
      query[field] = {
        ...(filter.converted ? { $ne: null } : {}),
        ...(filter.dateFrom ? { $gte: filter.dateFrom } : {}),
        ...(filter.dateBefore ? { $lt: filter.dateBefore } : {}),
      };
    }

    if (filter.search) {
      const re = new RegExp(filter.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query['$or'] = [
        { number: re },
        { title: re },
        { 'customer.name': re },
        { 'customer.phone': re },
      ];
    }

    const [docs, total] = await Promise.all([
      ProposalModel.find(query)
        .sort({ createdAt: -1 })
        .skip((filter.page - 1) * filter.pageSize)
        .limit(filter.pageSize),
      ProposalModel.countDocuments(query),
    ]);
    return { items: docs.map(toEntity), total };
  }
}
