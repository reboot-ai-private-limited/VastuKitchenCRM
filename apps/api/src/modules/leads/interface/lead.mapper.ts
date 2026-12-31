import type {
  CallDto,
  CallStatDto,
  LeadActivityDto,
  LeadDesignDto,
  LeadDto,
  VisitDto,
} from '@vastu/contracts';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { CallView, CallStatView } from '../application/usecases/calls.usecase.js';
import type { LeadDesignView } from '../application/usecases/designs.usecase.js';
import type { ActivityView } from '../application/usecases/timeline.usecase.js';
import type { VisitView } from '../application/usecases/visits.usecase.js';
import type { LeadView } from '../application/services/leadViews.js';

export const toLeadDto = ({
  lead,
  assigneeName,
  isStuck,
  estimators,
  team,
  teamLeadsCannotAssign,
  winOpensProjects,
}: LeadView): LeadDto => ({
  winOpensProjects,
  id: lead.id,
  name: lead.name,
  phone: lead.phone,
  altPhone: lead.altPhone,
  otherPhones: lead.otherPhones ?? [],
  email: lead.email,
  city: lead.city,
  notes: lead.notes,
  priority: lead.priority,
  coordinates: lead.coordinates ?? null,
  address: lead.address,
  contactName: lead.contactName,
  country: lead.country,
  productsOfInterest: lead.productsOfInterest,
  source: lead.source,
  status: lead.status,
  statusChangedAt: lead.statusChangedAt.toISOString(),
  isStuck,
  assignedTo:
    lead.assignedToId && assigneeName ? { id: lead.assignedToId, name: assigneeName } : null,
  lostReason: lead.lostReason,
  customerId: lead.customerId,
  lastContactedAt: lead.lastContactedAt?.toISOString() ?? null,
  nextFollowUpAt: lead.nextFollowUpAt?.toISOString() ?? null,
  nextAction: lead.nextAction,
  estimators,
  team,
  teamLeadsCannotAssign,
  measurementAt: lead.measurementAt?.toISOString() ?? null,
  estimateAt: lead.estimateAt?.toISOString() ?? null,
  createdAt: lead.createdAt.toISOString(),
});

export const toMeasurementLead = ({ lead }: LeadView) => ({
  id: lead.id,
  name: lead.name,
  contactName: lead.contactName,
  phone: lead.phone,
  altPhone: lead.altPhone,
  otherPhones: (lead.otherPhones ?? []).map(({ label, phone }) => ({ label, phone })),
  coordinates: lead.coordinates ?? null,
  address: lead.address,
  city: lead.city,
  country: lead.country,
  measurementAt: lead.measurementAt?.toISOString() ?? null,
  ...(lead.status === 'WON' && { status: lead.status }),
});

// Old mobile rows require a known badge and arrays even for contact-only records.
// Use a department label for active assignments, never the underlying commercial stage.
export function toLegacyLeadContact(view: LeadView, role: 'DESIGNER' | 'MEASUREMENT') {
  const contact = toMeasurementLead(view);
  const status = view.lead.status;
  const badge = role === 'DESIGNER'
    ? (status === 'DESIGN_DONE' ? 'DESIGN_DONE' : 'DESIGN_IN_PROGRESS')
    : (status === 'MEASUREMENT_DONE' ? 'MEASUREMENT_DONE' : contact.measurementAt ? 'MEASUREMENT_SCHEDULED' : 'NEW');
  return {
    ...contact,
    status: contact.status ?? badge,
    productsOfInterest: [],
    team: [],
    estimators: [],
    teamLeadsCannotAssign: [],
    statusChangedAt: '',
  };
}

export const toCallDto = ({ call, userName }: CallView): CallDto => ({
  id: call.id,
  leadId: call.leadId,
  user: { id: call.userId, name: userName },
  startedAt: call.startedAt.toISOString(),
  durationSec: call.durationSec,
  answered: call.answered,
  outcome: call.outcome,
  note: call.note,
});

export const toVisitDto = ({ visit, userName }: VisitView, storage: StoragePort): VisitDto => ({
  id: visit.id,
  leadId: visit.leadId,
  user: { id: visit.userId, name: userName },
  at: visit.at.toISOString(),
  latitude: visit.latitude,
  longitude: visit.longitude,
  note: visit.note,
  photoUrl: visit.photoUrl,
  purpose: visit.purpose,
  accuracyM: visit.accuracyM,
  media: visit.media.map((m) => {
    const urls = m.kind === 'VIDEO' ? storage.videoUrls(m.publicId) : storage.imageUrls(m.publicId);
    return {
      kind: m.kind,
      publicId: m.publicId,
      url: urls.url,
      thumbUrl: urls.thumbUrl,
      width: m.width,
      height: m.height,
      durationSec: m.durationSec,
    };
  }),
});

export const toActivityDto = ({ activity, byName }: ActivityView): LeadActivityDto => ({
  id: activity.id,
  type: activity.type,
  at: activity.at.toISOString(),
  by: activity.byUserId ? { id: activity.byUserId, name: byName ?? 'Unknown' } : null,
  data: activity.data,
});

export const toCallStatDto = ({ stat, userName }: CallStatView): CallStatDto => ({
  user: { id: stat.userId, name: userName },
  calls: stat.calls,
  answered: stat.answered,
  talkSeconds: stat.talkSeconds,
});

export const toLeadDesignDto = (
  { design, userName, deletedBy }: LeadDesignView,
  storage: StoragePort,
): LeadDesignDto => ({
  id: design.id,
  leadId: design.leadId,
  kind: design.kind,
  ...(design.deletedAt ? { deletedAt: design.deletedAt.toISOString(), deletedBy } : {}),
  final: design.final,
  user: { id: design.userId, name: userName },
  at: design.at.toISOString(),
  note: design.note,
  media: design.media.map((m) => {
    if (m.kind === 'VIDEO') {
      const urls = storage.videoUrls(m.publicId);
      return {
        kind: m.kind,
        publicId: m.publicId,
        fileName: m.fileName,
        url: urls.url,
        thumbUrl: urls.thumbUrl,
        downloadUrl: urls.url,
        width: m.width,
        height: m.height,
        durationSec: m.durationSec,
      };
    }
    const urls = storage.fileUrls(m.publicId, m.kind === 'IMAGE' ? 'IMAGE' : 'FILE', {
      resourceType: m.resourceType === 'raw' ? 'raw' : m.resourceType === 'image' ? 'image' : null,
      format: m.format,
    });
    return {
      kind: m.kind,
      publicId: m.publicId,
      fileName: m.fileName,
      url: urls.url,
      thumbUrl: urls.thumbUrl,
      downloadUrl: urls.downloadUrl,
      width: m.width,
      height: m.height,
      durationSec: m.durationSec,
    };
  }),
});
