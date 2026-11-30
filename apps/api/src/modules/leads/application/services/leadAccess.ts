import { DESIGN_VISIBLE_LEAD_STATUSES, type RoleName } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { scopeFor } from '@/shared/access/scope.js';
import type { Lead } from '../../domain/lead.entity.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';

export interface Actor {
  id: string;
  role: RoleName;
  /** Team leader / department head (ADR-0009 rev. 2). */
  isLead?: boolean | undefined;
}

/**
 * Loads a lead the actor is allowed to touch. A lead outside the actor's scope is reported as
 * NOT FOUND, not forbidden, so ids of other people's leads cannot be probed.
 */
export class LeadAccess {
  constructor(private readonly leads: LeadRepositoryPort) {}

  async load(id: string, actor: Actor): Promise<Lead> {
    const lead = await this.leads.findById(id);
    if (!lead) throw AppError.notFound('Lead not found.');
    if (actor.role === 'ESTIMATION') {
      // Their own estimates; the Estimation head sees every lead from measurement onwards.
      const head = actor.isLead === true && DESIGN_VISIBLE_LEAD_STATUSES.includes(lead.status);
      if (!lead.estimatorIds.includes(actor.id) && !head)
        throw AppError.notFound('Lead not found.');
      return lead;
    }
    if (actor.role === 'DESIGNER') {
      if (!DESIGN_VISIBLE_LEAD_STATUSES.includes(lead.status)) {
        throw AppError.notFound('Lead not found.');
      }
      return lead;
    }
    if (scopeFor(actor, 'leads') === 'assigned' && lead.assignedToId !== actor.id) {
      throw AppError.notFound('Lead not found.');
    }
    return lead;
  }
}
