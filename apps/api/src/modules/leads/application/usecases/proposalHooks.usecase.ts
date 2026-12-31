import { AppError } from '@/shared/errors/AppError.js';
import { CLOSED_LEAD_STATUSES, LEAD_STATUSES } from '@vastu/contracts';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { Actor, LeadAccess } from '../services/leadAccess.js';

export interface LeadForProposal {
  id: string;
  name: string;
  phone: string;
  customerId: string | null;
  city: string | null;
  assignedToId: string | null;
  productsOfInterest: string[];
}

/** The lead a proposal is about, if the actor may access it (else NOT FOUND, as everywhere). */
export class GetLeadForProposalUseCase {
  constructor(private readonly access: LeadAccess) {}

  async execute(actor: Actor, leadId: string): Promise<LeadForProposal> {
    if (actor.role === 'MEASUREMENT' || actor.role === 'DESIGNER') throw AppError.forbidden();
    const lead = await this.access.load(leadId, actor);
    return {
      id: lead.id,
      name: lead.name,
      phone: lead.phone,
      customerId: lead.customerId,
      city: lead.city,
      assignedToId: lead.assignedToId,
      productsOfInterest: [...lead.productsOfInterest],
    };
  }
}

/**
 * A proposal was sent: log it, and move the lead to PROPOSAL_SENT unless it is already finished.
 * Sending counts as movement even when the status is already PROPOSAL_SENT (a second proposal),
 * so `statusChangedAt` is reset — otherwise the lead would look stuck right after a send.
 */
export class RecordProposalSentUseCase {
  constructor(
    private readonly access: LeadAccess,
    private readonly leads: LeadRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    actor: Actor,
    leadId: string,
    info: { number: string; kind?: 'BROCHURE' | 'FILES' },
  ): Promise<void> {
    const lead = await this.access.load(leadId, actor);
    const now = this.now();
    // Captured first: a repository may hand back a live object that the update below mutates.
    const previousStatus = lead.status;
    const brochure = info.kind === 'BROCHURE';
    const next = brochure ? 'BROCHURE_SENT' : 'PROPOSAL_SENT';
    await this.activities.add({
      leadId,
      type: 'PROPOSAL_SENT',
      byUserId: actor.id,
      at: now,
      data: { number: info.number, kind: info.kind ?? 'FILES' },
    });

    if (CLOSED_LEAD_STATUSES.includes(previousStatus)) return;
    // A brochure never moves a lead back from further along (e.g. a proposal already sent).
    if (brochure && LEAD_STATUSES.indexOf(previousStatus) > LEAD_STATUSES.indexOf('BROCHURE_SENT'))
      return;
    await this.leads.update(leadId, { status: next, statusChangedAt: now });
    if (previousStatus !== next) {
      await this.activities.add({
        leadId,
        type: 'STATUS_CHANGED',
        byUserId: actor.id,
        at: now,
        data: { from: previousStatus, to: next, auto: true },
      });
    }
  }
}

/** The customer opened the proposal. No actor: it happened on the public page. */
export class RecordProposalSeenUseCase {
  constructor(
    private readonly activities: LeadActivityRepositoryPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(leadId: string, info: { number: string; kind?: 'BROCHURE' | 'FILES' }): Promise<void> {
    await this.activities.add({
      leadId,
      type: 'PROPOSAL_SEEN',
      byUserId: null,
      at: this.now(),
      data: { number: info.number, kind: info.kind ?? 'FILES' },
    });
  }
}
