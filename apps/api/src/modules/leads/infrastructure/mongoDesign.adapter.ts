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
  async editMeasurement(...[previous, note, extra, byId, at]: Parameters<LeadDesignRepositoryPort['editMeasurement']>) {
    const doc = await LeadDesignModel.findOneAndUpdate(
      { _id: previous.id, leadId: previous.leadId, kind: 'MEASUREMENT', note: previous.note,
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

  async listByLead(leadId: string, kind: LeadWorkKind): Promise<LeadDesign[]> {
    // Designs saved before kinds existed have none.
    const which = kind === 'DESIGN' ? { $in: ['DESIGN', null] } : kind;
    return (await LeadDesignModel.find({ leadId, kind: which }).sort({ at: -1 })).map(toEntity);
  }
}
