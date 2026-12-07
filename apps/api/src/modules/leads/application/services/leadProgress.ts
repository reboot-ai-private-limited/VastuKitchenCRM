import { CLOSED_LEAD_STATUSES, LEAD_STATUSES, type LeadStatus } from '@vastu/contracts';
import type { Lead } from '../../domain/lead.entity.js';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadEventsPort } from '../../domain/leadEvents.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';

const rank = (s: LeadStatus) => LEAD_STATUSES.indexOf(s);

/**
 * Moves a lead along when work happens on it. `forwardOnly` (a visit, a first draft) never takes a
 * lead backwards; a deliberate "final" upload may (a revised design after an estimate). Neither
 * touches a Won, Lost or invalid lead. The change is on the timeline marked automatic.
 */
export class LeadProgress {
  constructor(
    private readonly leads: LeadRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly events: LeadEventsPort,
  ) {}

  async move(
    lead: Lead,
    to: LeadStatus,
    o: { byUserId: string; at: Date; reason: string; forwardOnly: boolean },
  ): Promise<Lead> {
    if (CLOSED_LEAD_STATUSES.includes(lead.status) || lead.status === to) return lead;
    if (o.forwardOnly && rank(to) <= rank(lead.status)) return lead;
    const updated = await this.leads.update(lead.id, { status: to, statusChangedAt: o.at });
    if (!updated) return lead;
    await this.activities.add({
      leadId: lead.id,
      type: 'STATUS_CHANGED',
      byUserId: o.byUserId,
      at: o.at,
      data: { from: lead.status, to, automatic: true, note: o.reason },
    });
    if (to === 'MEASUREMENT_DONE') {
      this.events.leadMeasurementDone?.({
        leadId: lead.id,
        leadName: lead.name,
        byUserId: o.byUserId,
      });
    } else if (to === 'DESIGN_ESTIMATE_DONE') {
      this.events.leadEstimateDone?.({
        leadId: lead.id,
        leadName: lead.name,
        assignedToId: lead.assignedToId,
        byUserId: o.byUserId,
      });
    }
    return updated;
  }
}
