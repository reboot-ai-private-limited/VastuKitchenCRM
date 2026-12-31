import { isValidObjectId, type HydratedDocument } from 'mongoose';
import { CLOSED_LEAD_STATUSES } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { escapeRegex, isDuplicateKey } from '@/shared/db/mongoErrors.js';
import type {
  Lead,
  LeadListFilter,
  LeadMember,
  LeadPatch,
  NewLead,
} from '../domain/lead.entity.js';
import type { LeadRepositoryPort, StuckQuery } from '../domain/lead.repository.port.js';
import { LeadModel, type LeadDoc } from './lead.schema.js';

const idOrNull = (v: { toString(): string } | null): string | null => (v ? v.toString() : null);

function toEntity(doc: HydratedDocument<LeadDoc>): Lead {
  return {
    id: doc.id as string,
    name: doc.name,
    phone: doc.phone ?? '',
    altPhone: doc.altPhone,
    otherPhones: (doc.otherPhones ?? []).map((p) => ({ label: p.label, phone: p.phone })),
    email: doc.email,
    city: doc.city,
    notes: doc.notes,
    priority: doc.priority ?? null,
    coordinates: doc.coordinates ?? null,
    address: doc.address ?? null,
    contactName: doc.contactName ?? null,
    country: doc.country ?? 'IN',
    productsOfInterest: doc.productsOfInterest ?? [],
    source: doc.source,
    status: doc.status,
    statusChangedAt: doc.statusChangedAt,
    assignedToId: idOrNull(doc.assignedToId),
    lostReason: doc.lostReason,
    customerId: idOrNull(doc.customerId),
    newProjectRequested: doc.newProjectRequested ?? false,
    createdById: idOrNull(doc.createdById),
    // Leads saved before these fields existed have none of them.
    lastContactedAt: doc.lastContactedAt ?? null,
    nextFollowUpAt: doc.nextFollowUpAt ?? null,
    nextAction: doc.nextAction ?? null,
    estimatorIds: (doc.estimatorIds ?? []).map((e) => e.toString()),
    estimatorLeadId: idOrNull(doc.estimatorLeadId ?? null),
    members: (doc.members ?? []).map((m) => ({
      userId: m.userId.toString(),
      part: m.part as LeadMember['part'],
      addedById: m.addedById.toString(),
      addedAt: m.addedAt,
    })),
    measurementAt: doc.measurementAt ?? null,
    estimateAt: doc.estimateAt ?? null,
    createdAt: doc.createdAt,
  };
}

const duplicatePhone = () => AppError.conflict('A lead with this phone number already exists.');

export class MongoLeadRepository implements LeadRepositoryPort {
  async findById(id: string): Promise<Lead | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await LeadModel.findById(id);
    return doc ? toEntity(doc) : null;
  }

  async findByPhone(phone: string): Promise<Lead | null> {
    if (!phone) return null;
    // The primary owner of a number wins over a lead that only lists it as an extra.
    const doc =
      (await LeadModel.findOne({ phone })) ??
      (await LeadModel.findOne({ $or: [{ altPhone: phone }, { 'otherPhones.phone': phone }] }));
    return doc ? toEntity(doc) : null;
  }

  async findByPhones(phones: string[]): Promise<Lead[]> {
    return (
      await LeadModel.find({
        $or: [
          { phone: { $in: phones } },
          { altPhone: { $in: phones } },
          { 'otherPhones.phone': { $in: phones } },
        ],
      })
    ).map(toEntity);
  }

  async findByIds(ids: string[]): Promise<Lead[]> {
    const valid = ids.filter((id) => isValidObjectId(id));
    return (await LeadModel.find({ _id: { $in: valid } })).map(toEntity);
  }

  async findByCustomerId(customerId: string): Promise<Lead | null> {
    if (!isValidObjectId(customerId)) return null;
    const doc = await LeadModel.findOne({ customerId });
    return doc ? toEntity(doc) : null;
  }

  async findStuck(q: StuckQuery): Promise<Lead[]> {
    const docs = await LeadModel.find({
      statusChangedAt: { $lt: q.before, $gt: q.after },
      status: { $nin: [...CLOSED_LEAD_STATUSES, ...q.excludeStatuses] },
    })
      .sort({ statusChangedAt: 1 })
      .limit(q.limit);
    return docs.map(toEntity);
  }

  async create(lead: NewLead): Promise<Lead> {
    try {
      return toEntity(await LeadModel.create(lead));
    } catch (err) {
      if (isDuplicateKey(err)) throw duplicatePhone();
      throw err;
    }
  }

  async update(id: string, patch: LeadPatch): Promise<Lead | null> {
    if (!isValidObjectId(id)) return null;
    try {
      const doc = await LeadModel.findByIdAndUpdate(id, { $set: patch }, { new: true });
      return doc ? toEntity(doc) : null;
    } catch (err) {
      if (isDuplicateKey(err)) throw duplicatePhone();
      throw err;
    }
  }

  async list(filter: LeadListFilter): Promise<{ items: Lead[]; total: number }> {
    const query: Record<string, unknown> = {};
    if (filter.status) query['status'] = filter.status;
    else if (filter.statuses) query['status'] = { $in: filter.statuses };
    // A search finds finished leads too, so nobody adds a number that is already there.
    else if (filter.excludeLost && !filter.search) query['status'] = { $nin: CLOSED_LEAD_STATUSES };
    if (filter.source) {
      query['source'] = Array.isArray(filter.source) ? { $in: filter.source } : filter.source;
    }
    if (filter.product) {
      query['productsOfInterest'] = Array.isArray(filter.product)
        ? { $in: filter.product }
        : filter.product;
    }
    if (filter.priority) query['priority'] = { $in: filter.priority };
    if (filter.customersOnly) query['customerId'] = { $ne: null };

    if (filter.memberId !== undefined) {
      if (!isValidObjectId(filter.memberId)) return { items: [], total: 0 };
      const or: Record<string, unknown>[] = [
        { assignedToId: filter.memberId },
        { estimatorIds: filter.memberId },
        { 'members.userId': filter.memberId },
      ];
      if (filter.orStatuses) or.push({ status: { $in: filter.orStatuses } });
      if (filter.orOwned)
        or.push({ assignedToId: { $ne: null }, status: { $nin: ['LOST', 'INVALID_DATA'] } });
      query['$and'] = [{ $or: or }];
    }
    if (filter.estimatorId !== undefined) {
      if (!isValidObjectId(filter.estimatorId)) return { items: [], total: 0 };
      query['estimatorIds'] = filter.estimatorId;
    }
    if (filter.assignedToId !== undefined) {
      // An id that is not even a valid ObjectId can match nothing.
      if (filter.assignedToId !== null && !isValidObjectId(filter.assignedToId)) {
        return { items: [], total: 0 };
      }
      query['assignedToId'] = filter.assignedToId;
    }
    if (filter.hasOwner) {
      if (filter.assignedToId === null) return { items: [], total: 0 };
      if (filter.assignedToId === undefined) query['assignedToId'] = { $ne: null };
    }

    if (filter.stuckBefore) query['statusChangedAt'] = { $lt: filter.stuckBefore };
    // `$lt` on a date never matches null, so leads with no follow-up drop out.
    if (filter.followUpBefore)
      query['nextFollowUpAt'] = {
        $lt: filter.followUpBefore,
        ...(filter.followUpFrom ? { $gte: filter.followUpFrom } : {}),
      };

    // Stuck and follow-up due never apply to finished leads, whatever status filter was also given.
    if (filter.stuckBefore || filter.followUpBefore) {
      if (filter.status) {
        if (CLOSED_LEAD_STATUSES.includes(filter.status)) return { items: [], total: 0 };
      } else if (filter.statuses) {
        // Keep the caller's visibility limit (designers) while dropping finished stages.
        query['status'] = { $in: filter.statuses.filter((s) => !CLOSED_LEAD_STATUSES.includes(s)) };
      } else {
        query['status'] = { $nin: CLOSED_LEAD_STATUSES };
      }
    }

    if (filter.search) {
      const rx = new RegExp(escapeRegex(filter.search), 'i');
      query['$or'] = [
        { name: rx },
        { phone: rx },
        { altPhone: rx },
        { 'otherPhones.phone': rx },
        { city: rx },
        { contactName: rx },
      ];
    }

    const [docs, total] = await Promise.all([
      LeadModel.find(query)
        .sort(
          filter.followUpBefore
            ? { nextFollowUpAt: 1 }
            : filter.customersOnly
              ? { statusChangedAt: -1 }
              : { createdAt: -1 },
        )
        .skip((filter.page - 1) * filter.pageSize)
        .limit(filter.pageSize),
      LeadModel.countDocuments(query),
    ]);
    return { items: docs.map(toEntity), total };
  }
}
