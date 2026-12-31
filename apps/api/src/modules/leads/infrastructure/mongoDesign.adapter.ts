import type { HydratedDocument } from 'mongoose';
import type { LeadWorkKind } from '@vastu/contracts';
import type {
  LeadDesign,
  LeadDesignRepositoryPort,
  NewLeadDesign,
} from '../domain/design.entity.js';
import { LeadDesignModel, type LeadDesignDoc } from './leadDesign.schema.js';

const toEntity = (doc: HydratedDocument<LeadDesignDoc>): LeadDesign => ({
  id: doc.id as string,
  leadId: doc.leadId.toString(),
  kind: doc.kind ?? 'DESIGN',
  final: doc.final ?? true,
  userId: doc.userId.toString(),
  at: doc.at,
  ...(doc.deletedAt ? { deletedAt: doc.deletedAt } : {}),
  ...(doc.deletedById ? { deletedById: doc.deletedById } : {}),
  note: doc.note,
  media: (doc.media ?? []).map((m) => ({
    kind: m.kind,
    publicId: m.publicId,
    fileName: m.fileName ?? null,
    width: m.width ?? null,
    height: m.height ?? null,
    bytes: m.bytes ?? null,
    durationSec: m.durationSec ?? null,
    resourceType: m.resourceType ?? null,
    format: m.format ?? null,
  })),
});

export class MongoLeadDesignRepository implements LeadDesignRepositoryPort {
  async editEntry(...[previous, note, extra, byId, at]: Parameters<LeadDesignRepositoryPort['editEntry']>) {
    const doc = await LeadDesignModel.findOneAndUpdate(
      { _id: previous.id, leadId: previous.leadId, kind: previous.kind === 'DESIGN' ? { $in: ['DESIGN', null] } : previous.kind,
        deletedAt: null, note: previous.note,
        final: previous.final, media: { $size: previous.media.length } },
      { $set: { note }, $push: {
        media: { $each: extra },
        edits: { byId, at, previousNote: previous.note, addedFiles: extra.map((file) => file.publicId) },
      } },
      { new: true },
    );
    return doc ? toEntity(doc) : null;
  }

  async create(design: NewLeadDesign): Promise<LeadDesign> {
    return toEntity(await LeadDesignModel.create(design));
  }

  async setDeleted(previous: LeadDesign, deleted: boolean, byId: string, at: Date) {
    // Designs saved before kinds existed have none.
    const which = previous.kind === 'DESIGN' ? { $in: ['DESIGN', null] } : previous.kind;
    const result = await LeadDesignModel.updateOne(
      {
        _id: previous.id, leadId: previous.leadId, kind: which,
        userId: previous.userId, final: previous.final, deletedAt: previous.deletedAt ?? null,
        note: previous.note, media: { $size: previous.media.length },
      },
      {
        $set: { deletedAt: deleted ? at : null, deletedById: deleted ? byId : null },
        $push: { deletionHistory: { byId, at, deleted } },
      },
    );
    return result.modifiedCount === 1;
  }

  async listByLead(leadId: string, kind: LeadWorkKind, deleted = false): Promise<LeadDesign[]> {
    // Designs saved before kinds existed have none.
    const which = kind === 'DESIGN' ? { $in: ['DESIGN', null] } : kind;
    return (await LeadDesignModel.find({ leadId, kind: which, deletedAt: deleted ? { $ne: null } : null }).sort({ at: -1 })).map(toEntity);
  }
}
