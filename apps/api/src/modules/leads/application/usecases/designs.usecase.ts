import {
  MAX_MEDIA_PER_VISIT,
  PART_ROLE,
  type CompleteLeadDesignBodyDto,
  type LeadStatus,
  type LeadWorkKind,
  type UploadTicketDto,
} from '@vastu/contracts';
import { can } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import { isInFolder, leadDesignFolder, leadWorkFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type {
  LeadDesign,
  LeadDesignMedia,
  LeadDesignRepositoryPort,
} from '../../domain/design.entity.js';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadEventsPort } from '../../domain/leadEvents.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { Actor, LeadAccess } from '../services/leadAccess.js';
import type { LeadProgress } from '../services/leadProgress.js';
import { nameMap } from '../services/leadViews.js';

export interface LeadDesignView {
  design: LeadDesign;
  deletedBy?: string;
  userName: string;
}

const WORK_STATUS: Record<LeadWorkKind, LeadStatus> = {
  MEASUREMENT: 'MEASUREMENT_DONE',
  DESIGN: 'DESIGN_DONE',
  ESTIMATE: 'DESIGN_ESTIMATE_DONE',
};
const WORK_LABEL: Record<LeadWorkKind, string> = {
  MEASUREMENT: 'measurement',
  DESIGN: 'design',
  ESTIMATE: 'estimate',
};

/** Where each kind's files are uploaded (design keeps its original folder). */
export const workFolder = (root: string, leadId: string, kind: LeadWorkKind): string =>
  kind === 'DESIGN' ? leadDesignFolder(root, leadId) : leadWorkFolder(root, leadId, kind);

/** Issues a signed ticket to upload measurement, design or estimate files for a lead. */
export class SignLeadDesignUploadUseCase {
  constructor(
    private readonly access: LeadAccess,
    private readonly storage: StoragePort,
  ) {}

  async execute(
    actor: Actor,
    leadId: string,
    kind: LeadWorkKind = 'DESIGN',
  ): Promise<UploadTicketDto> {
    const lead = await this.access.load(leadId, actor);
    if ((kind === 'MEASUREMENT' || actor.role === 'DESIGNER') && lead.status === 'WON') throw AppError.conflict('Won leads are locked.');
    assertMayAdd(actor, kind);
    return this.storage.signFileUpload(workFolder(this.storage.rootFolder, leadId, kind));
  }
}

/** Anyone of the department (who can open the lead) adds an entry; Sales and Admin too. */
function assertWorkKind(actor: Actor, kind: LeadWorkKind): void {
  if ((actor.role === 'MEASUREMENT' || actor.role === 'DESIGNER') && PART_ROLE[kind] !== actor.role)
    throw AppError.forbidden();
}

function assertMayAdd(actor: Actor, kind: LeadWorkKind): void {
  assertWorkKind(actor, kind);
  if (kind === 'MEASUREMENT' && actor.role !== 'CUSTOMER' && actor.role !== 'WORKER') return;
  if (actor.role !== 'ADMIN' && actor.role !== 'SALES' && actor.role !== PART_ROLE[kind])
    throw AppError.forbidden(`Only the ${WORK_LABEL[kind]} team or Sales can add this.`);
}

/** Final: Admin, the department lead, the lead's sales owner or the Sales leader. */
function mayMarkFinal(actor: Actor, lead: { assignedToId: string | null }): boolean {
  if (actor.role === 'ADMIN' || actor.isLead === true) return true;
  return actor.role === 'SALES' && lead.assignedToId === actor.id;
}

/**
 * Adds a measurement, design or estimate entry (note + files), newest first. "Final" (the
 * department lead or an Admin) moves the lead to Measurement / Design / Estimate done, and may
 * bring it back there after later stages (a revision). The first design draft moves a lead
 * forward to Design in progress.
 */
export class CompleteLeadDesignUseCase {
  constructor(
    private readonly access: LeadAccess,
    private readonly leads: LeadRepositoryPort,
    private readonly designs: LeadDesignRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly events: LeadEventsPort,
    private readonly storage: StoragePort,
    private readonly maxMedia: number = MAX_MEDIA_PER_VISIT,
    private readonly now: () => Date = () => new Date(),
    private readonly progress?: LeadProgress,
  ) {}

  async execute(
    actor: Actor,
    leadId: string,
    input: CompleteLeadDesignBodyDto,
    kind: LeadWorkKind = 'DESIGN',
  ): Promise<LeadDesignView> {
    const lead = await this.access.load(leadId, actor);
    assertMayAdd(actor, kind);
    if (input.editMeasurement && (kind !== 'MEASUREMENT' || input.editEntry))
      throw AppError.badRequest('Invalid measurement edit.');
    const edit = input.editEntry ?? input.editMeasurement;
    if ((edit || kind === 'MEASUREMENT' || actor.role === 'DESIGNER') && lead.status === 'WON') throw AppError.conflict('Won leads are locked.');
    if (edit && input.final) throw AppError.badRequest('Editing cannot change approval.');
    // The old design route has no "final" switch: every upload there was the finished design.
    const final = input.final ?? (!edit && kind === 'DESIGN');
    const canApprove = mayMarkFinal(actor, lead) &&
      (kind !== 'MEASUREMENT' || (can(actor.role, 'leads', 'EDIT') && ['ADMIN', 'SALES', 'MEASUREMENT'].includes(actor.role)));
    if (final && !canApprove)
      throw AppError.forbidden(
        `Only the ${WORK_LABEL[kind]} team lead or the lead's sales person marks it final.`,
      );
    if ((input.media?.length ?? 0) > this.maxMedia) {
      throw AppError.badRequest(`At most ${this.maxMedia} files can be attached at once.`);
    }

    const folder = workFolder(this.storage.rootFolder, leadId, kind);
    const media: LeadDesignMedia[] = (input.media ?? []).map((m) => {
      if (!isInFolder(m.publicId, folder)) {
        throw AppError.badRequest('One of the uploaded files does not belong to this lead.');
      }
      return {
        kind: m.kind,
        publicId: m.publicId,
        fileName: m.fileName ?? null,
        width: m.width ?? null,
        height: m.height ?? null,
        bytes: m.bytes ?? null,
        durationSec: m.durationSec ?? null,
        resourceType: m.resourceType ?? null,
        format: m.format ?? null,
      };
    });
    if (edit) {
      const label = WORK_LABEL[kind].charAt(0).toUpperCase() + WORK_LABEL[kind].slice(1);
      const previous = (await this.designs.listByLead(leadId, kind)).find((d) => d.id === edit.id);
      if (!previous) throw AppError.notFound(`${label} not found.`);
      if (previous.final && !canApprove) throw AppError.forbidden(`Only an approver can edit a final ${WORK_LABEL[kind]}.`);
      if (previous.note !== edit.previousNote) throw AppError.conflict(`${label} changed. Reload before editing.`);
      if (previous.media.length + media.length > this.maxMedia) throw AppError.badRequest('Too many attachments.');
      if (!input.note && !previous.media.length && !media.length) throw AppError.badRequest('Add a note or a file.');
      const design = await this.designs.editEntry(previous, input.note ?? null, media, actor.id, this.now());
      if (!design) throw AppError.conflict(`${label} changed. Reload before editing.`);
      const names = await nameMap(this.directory, [design.userId]);
      return { design, userName: names.get(design.userId) ?? '' };
    }
    if (!input.note && media.length === 0)
      throw AppError.badRequest('Add a note or at least one file.');

    const now = this.now();
    const design = await this.designs.create({
      leadId,
      kind,
      final,
      userId: actor.id,
      at: now,
      note: input.note ?? null,
      media,
    });

    const nextStatus: LeadStatus = final
      ? WORK_STATUS[kind]
      : kind === 'DESIGN'
        ? 'DESIGN_IN_PROGRESS'
        : lead.status;
    let to = lead.status;
    if (this.progress && nextStatus !== lead.status) {
      to = (
        await this.progress.move(lead, nextStatus, {
          byUserId: actor.id,
          at: now,
          reason: final ? `Final ${WORK_LABEL[kind]} added` : `First ${WORK_LABEL[kind]} added`,
          forwardOnly: !final,
        })
      ).status;
    }

    await this.activities.add({
      leadId,
      type: kind === 'DESIGN' && final ? 'DESIGN_COMPLETED' : 'WORK_ADDED',
      byUserId: actor.id,
      at: now,
      data: {
        kind,
        final,
        from: lead.status,
        to,
        note: design.note,
        mediaCount: design.media.length,
      },
    });

    const names = await nameMap(this.directory, [actor.id]);
    const byName = names.get(actor.id) ?? 'Someone';
    if (kind === 'DESIGN' && final) {
      this.events.leadDesignCompleted?.({
        leadId: lead.id,
        leadName: lead.name,
        assignedToId: lead.assignedToId,
        designerName: byName,
        mediaCount: design.media.length,
        byUserId: actor.id,
      });
    }

    return { design, userName: byName };
  }
}

export class SetMeasurementDeletedUseCase {
  constructor(
    private readonly access: LeadAccess,
    private readonly designs: LeadDesignRepositoryPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    actor: Actor,
    leadId: string,
    id: string,
    deleted: boolean,
    kind: LeadWorkKind = 'MEASUREMENT',
  ) {
    const lead = await this.access.load(leadId, actor);
    assertMayAdd(actor, kind);
    if (lead.status === 'WON') throw AppError.conflict('Won leads are locked.');
    if (!deleted && actor.role !== 'ADMIN') throw AppError.forbidden();
    const label = WORK_LABEL[kind].charAt(0).toUpperCase() + WORK_LABEL[kind].slice(1);
    const previous = (await this.designs.listByLead(leadId, kind, !deleted))
      .find((row) => row.id === id);
    if (!previous) throw AppError.notFound(`${label} not found.`);
    if (actor.role !== 'ADMIN' && (previous.final || previous.userId !== actor.id))
      throw AppError.forbidden(`You may only delete your own draft ${WORK_LABEL[kind]}s.`);
    if (!(await this.designs.setDeleted(previous, deleted, actor.id, this.now())))
      throw AppError.conflict(`${label} changed. Reload before continuing.`);
  }
}

export class ListLeadDesignsUseCase {
  constructor(
    private readonly access: LeadAccess,
    private readonly designs: LeadDesignRepositoryPort,
    private readonly directory: UserDirectoryPort,
  ) {}

  async execute(
    actor: Actor,
    leadId: string,
    kind: LeadWorkKind = 'DESIGN',
    deleted = false,
  ): Promise<LeadDesignView[]> {
    await this.access.load(leadId, actor);
    assertWorkKind(actor, kind);
    if (deleted && actor.role !== 'ADMIN') throw AppError.forbidden();
    const items = await this.designs.listByLead(leadId, kind, deleted);
    const names = await nameMap(
      this.directory,
      items.flatMap((d) => d.deletedById ? [d.userId, d.deletedById] : [d.userId]),
    );
    return items.map((design) => ({
      design, userName: names.get(design.userId) ?? '',
      ...(design.deletedById ? { deletedBy: names.get(design.deletedById) ?? 'Former staff' } : {}),
    }));
  }
}
