import type { SetEstimatorsBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { LeadEventsPort } from '../../domain/leadEvents.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { Actor, LeadAccess } from '../services/leadAccess.js';
import type { LeadView, LeadViewBuilder } from '../services/leadViews.js';

/** The Admin, the Sales leader, or the Estimation head. */
export const canSetEstimators = (actor: Actor): boolean =>
  actor.role === 'ADMIN' ||
  (actor.isLead === true && (actor.role === 'SALES' || actor.role === 'ESTIMATION'));

/**
 * Puts the Estimation team on a lead (usually after measurement) and names their lead. They see
 * the lead, update the estimate stages and upload the estimate; when the lead is won they join the
 * project team.
 */
export class SetEstimatorsUseCase {
  constructor(
    private readonly access: LeadAccess,
    private readonly leads: LeadRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly events: LeadEventsPort,
    private readonly views: LeadViewBuilder,
  ) {}

  async execute(actor: Actor, id: string, input: SetEstimatorsBodyDto): Promise<LeadView> {
    if (!canSetEstimators(actor) || !(await this.access.mayStaffOwnTeam(actor)))
      throw AppError.forbidden();
    const lead = await this.access.load(id, actor);
    const before = [...lead.estimatorIds];
    const userIds = [...new Set(input.userIds)];
    const users = await this.directory.find(userIds);
    for (const userId of userIds) {
      const u = users.find((x) => x.id === userId);
      if (!u || u.role !== 'ESTIMATION' || u.active === false) {
        throw AppError.badRequest('Pick active people from the Estimation team.', [
          { path: ['userIds'], message: `${userId} is not an active estimator` },
        ]);
      }
    }
    const leadId = input.leadId ?? userIds[0] ?? null;
    if (leadId && !userIds.includes(leadId)) {
      throw AppError.badRequest('The team lead must be one of the estimators chosen.', [
        { path: ['leadId'], message: 'Not in the team' },
      ]);
    }
    const updated = await this.leads.update(id, { estimatorIds: userIds, estimatorLeadId: leadId });
    if (!updated) throw AppError.notFound('Lead not found.');

    const added = userIds.filter((u) => !before.includes(u));
    if (added.length > 0)
      this.events.leadEstimatorsAssigned?.({
        leadId: id,
        leadName: lead.name,
        userIds: added,
        byUserId: actor.id,
      });
    const [view] = await this.views.build([updated]);
    return view!;
  }
}

/** Who can be put on a lead as estimator (same people who may assign them can ask). */
export class EstimatorCandidatesUseCase {
  constructor(
    private readonly directory: UserDirectoryPort,
    private readonly access: LeadAccess,
  ) {}

  async execute(actor: Actor) {
    if (!canSetEstimators(actor) || !(await this.access.mayStaffOwnTeam(actor)))
      throw AppError.forbidden();
    return ((await this.directory.activeStaffWithRole?.('ESTIMATION')) ?? []).map((u) => ({
      id: u.id,
      name: u.name,
    }));
  }
}
