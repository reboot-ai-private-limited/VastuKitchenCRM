import { isValidObjectId, type HydratedDocument } from 'mongoose';
import { AppError } from '@/shared/errors/AppError.js';
import { escapeRegex, isDuplicateKey } from '@/shared/db/mongoErrors.js';
import type { ProjectRepositoryPort } from '../domain/ports.js';
import type {
  NewProject,
  Project,
  ProjectListFilter,
  ProjectPatch,
} from '../domain/project.entity.js';
import { ProjectModel, type ProjectDoc } from './project.schema.js';

const idOrNull = (v: { toString(): string } | null): string | null => (v ? v.toString() : null);

function toEntity(doc: HydratedDocument<ProjectDoc>): Project {
  return {
    id: doc.id as string,
    name: doc.name,
    orderNumber: doc.orderNumber ?? null,
    customerId: doc.customerId.toString(),
    leadId: idOrNull(doc.leadId),
    wonLeadId: idOrNull(doc.wonLeadId),
    ...(doc.salesBrief && { salesBrief: doc.salesBrief }),
    siteAddress: doc.siteAddress,
    value: doc.value,
    stage: doc.stage,
    // Projects from before steps existed: closed = handed over, otherwise still in design until
    // operations says otherwise.
    step: doc.step ?? (doc.stage === 'CLOSED' ? 'HANDED_OVER' : 'DESIGN'),
    stepLate: doc.stepLate ?? false,
    designStage: doc.designStage,
    projectTypeId: doc.projectTypeId ?? null,
    designerId: idOrNull(doc.designerId),
    memberIds: doc.memberIds.map((m) => m.toString()),
    leadIds: (doc.leadIds ?? []).map((m) => m.toString()),
    pendingMemberIds: (doc.pendingMemberIds ?? []).map((m) => m.toString()),
    paymentClearedAt: doc.paymentClearedAt ?? null,
    createdById: idOrNull(doc.createdById),
    closedAt: doc.closedAt,
    review: doc.review ?? null,
    createdAt: doc.createdAt,
  };
}

function handleOrderConflict(error: unknown): never {
  if (isDuplicateKey(error) && (error as { keyPattern?: { orderNumber?: number } }).keyPattern?.orderNumber)
    throw AppError.conflict('This order number is already used by another project.');
  throw error;
}

export class MongoProjectRepository implements ProjectRepositoryPort {
  async create(project: NewProject): Promise<Project> {
    return toEntity(await ProjectModel.create(project).catch(handleOrderConflict));
  }

  async createFromWonLead(
    project: NewProject & { wonLeadId: string },
  ): Promise<{ project: Project; created: boolean }> {
    try {
      return { project: toEntity(await ProjectModel.create(project)), created: true };
    } catch (err) {
      // The unique wonLeadId index says this lead already has its project.
      if (!isDuplicateKey(err)) throw err;
      const existing = await ProjectModel.findOne({ wonLeadId: project.wonLeadId });
      if (!existing) throw err;
      return { project: toEntity(existing), created: false };
    }
  }

  async findById(id: string): Promise<Project | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await ProjectModel.findById(id);
    return doc ? toEntity(doc) : null;
  }

  async findByCustomerIds(customerIds: string[]): Promise<Project[]> {
    const valid = customerIds.filter((id) => isValidObjectId(id));
    return (await ProjectModel.find({ customerId: { $in: valid } }).sort({ createdAt: -1 })).map(
      toEntity,
    );
  }

  async findByIds(ids: string[]): Promise<Project[]> {
    const valid = ids.filter((id) => isValidObjectId(id));
    return (await ProjectModel.find({ _id: { $in: valid } })).map(toEntity);
  }

  async update(id: string, patch: ProjectPatch): Promise<Project | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await ProjectModel.findByIdAndUpdate(id, { $set: patch }, { new: true }).catch(handleOrderConflict);
    return doc ? toEntity(doc) : null;
  }

  async list(filter: ProjectListFilter): Promise<{ items: Project[]; total: number }> {
    const query: Record<string, unknown> = {};
    for (const key of ['designerId', 'customerId', 'leadId'] as const) {
      const value = filter[key];
      if (value === undefined) continue;
      // An id that is not even a valid ObjectId can match nothing.
      if (!isValidObjectId(value)) return { items: [], total: 0 };
      query[key] = value;
    }
    if (filter.stage) query['stage'] = filter.stage;
    if (filter.step === 'DESIGN')
      query['$and'] = [{ $or: [{ step: 'DESIGN' }, { step: null, stage: { $ne: 'CLOSED' } }] }];
    else if (filter.step === 'HANDED_OVER')
      query['$and'] = [{ $or: [{ step: 'HANDED_OVER' }, { step: null, stage: 'CLOSED' }] }];
    else if (filter.step) query['step'] = filter.step;
    if (filter.late) query['stepLate'] = true;
    if (filter.designStage) query['designStage'] = filter.designStage;
    if (filter.search) {
      const pattern = new RegExp(escapeRegex(filter.search), 'i');
      // Keep the visibility restriction and any stage conditions intact.
      query['$and'] = [
        ...((query['$and'] as unknown[]) ?? []),
        { $or: [{ name: pattern }, { orderNumber: pattern }] },
      ];
    }
    if (filter.visibleTo !== undefined) {
      if (!isValidObjectId(filter.visibleTo)) return { items: [], total: 0 };
      query['$or'] = [
        { customerId: filter.visibleTo },
        { memberIds: filter.visibleTo },
        ...(filter.orLeadIds?.length ? [{ leadId: { $in: filter.orLeadIds } }] : []),
        ...(filter.orInStages?.length ? [{ stage: { $in: filter.orInStages } }] : []),
      ];
    }
    if (filter.clearedOnly) query['paymentClearedAt'] = { $ne: null };

    const [docs, total] = await Promise.all([
      ProjectModel.find(query)
        .sort({ createdAt: -1 })
        .skip((filter.page - 1) * filter.pageSize)
        .limit(filter.pageSize),
      ProjectModel.countDocuments(query),
    ]);
    return { items: docs.map(toEntity), total };
  }
}
