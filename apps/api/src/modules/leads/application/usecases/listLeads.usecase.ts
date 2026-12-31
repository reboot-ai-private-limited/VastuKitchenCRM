import type { ListLeadsQueryDto } from '@vastu/contracts';
import type { BusinessClock } from '@/shared/time/businessClock.js';
import { addDays } from '@/shared/time/businessDate.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import {
  isSalesLeader,
  seesOwnedLeads,
  visibilityOf,
  type Actor,
  type TeamLeadSwitch,
} from '../services/leadAccess.js';
import type { LeadView, LeadViewBuilder } from '../services/leadViews.js';

export class ListLeadsUseCase {
  constructor(
    private readonly leads: LeadRepositoryPort,
    private readonly views: LeadViewBuilder,
    private readonly stuckDays: () => Promise<number>,
    private readonly clock: BusinessClock,
    private readonly now: () => Date = () => new Date(),
    private readonly leadersSeeUnassigned: () => Promise<boolean> = async () => true,
    private readonly teamLeadSwitch: TeamLeadSwitch = async () => true,
  ) {}

  async execute(
    actor: Actor,
    query: ListLeadsQueryDto,
  ): Promise<{ items: LeadView[]; total: number }> {
    if (actor.role === 'MEASUREMENT' || actor.role === 'DESIGNER') {
      const scope = visibilityOf(actor);
      // These contact lists do not expose sales stages. Older apps subtract WON and
      // INVALID_DATA totals from the list count, so never return all contacts for a stage.
      if (query.status?.length || query.followUp || query.followUpDue || query.stuck)
        return { items: [], total: 0 };
      const { page, pageSize, search } = query;
      const { items, total } = await this.leads.list({
        page, pageSize, search,
        memberId: scope.all ? undefined : scope.memberId,
        orStatuses: !scope.all && scope.orStatuses ? [...scope.orStatuses] : undefined,
      });
      return { items: await this.views.build(items), total };
    }
    // Everyone else sees the leads they are on; a department head also their stages.
    const v = visibilityOf(actor, await seesOwnedLeads(actor, this.teamLeadSwitch));
    let assignedToId: string | null | undefined;
    if (query.assignedTo === 'me') assignedToId = actor.id;
    // Someone who sees only their own leads cannot widen that by asking for another owner's.
    else if (!v.all) assignedToId = undefined;
    else if (query.assignedTo === 'unassigned') assignedToId = null;
    else assignedToId = query.assignedTo;

    // Day boundaries where the business is: 0 = the start of today.
    const day = (offset: number) =>
      this.clock.at(addDays(this.clock.dateOf(this.now()), offset), '00:00');
    const window = {
      OVERDUE: { followUpBefore: day(0) },
      TODAY: { followUpFrom: day(0), followUpBefore: day(1) },
      WEEK: { followUpFrom: day(0), followUpBefore: day(7) },
    };

    const { items, total } = await this.leads.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status?.length === 1 ? query.status[0] : undefined,
      statuses: query.status && query.status.length > 1 ? query.status : undefined,
      source: query.source,
      product: query.product,
      priority: query.priority,
      assignedToId,
      memberId: v.all ? undefined : v.memberId,
      orStatuses: v.all || !v.orStatuses ? undefined : [...v.orStatuses],
      orOwned: v.all ? undefined : v.orOwned,
      // A Sales leader sees the whole team's leads; with the setting off, not the unassigned ones.
      hasOwner: isSalesLeader(actor) && !(await this.leadersSeeUnassigned()) ? true : undefined,
      stuckBefore:
        query.stuck === true
          ? new Date(this.now().getTime() - (await this.stuckDays()) * 86_400_000)
          : undefined,
      excludeLost: query.excludeLost === true && !query.status?.length ? true : undefined,
      // Due means any time up to the end of today where the business is.
      ...(query.followUp
        ? window[query.followUp]
        : { followUpBefore: query.followUpDue === true ? day(1) : undefined }),
    });
    return { items: await this.views.build(items), total };
  }
}
