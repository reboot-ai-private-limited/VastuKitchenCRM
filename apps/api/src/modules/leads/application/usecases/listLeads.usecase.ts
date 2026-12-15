import type { ListLeadsQueryDto } from '@vastu/contracts';
import type { BusinessClock } from '@/shared/time/businessClock.js';
import { addDays } from '@/shared/time/businessDate.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import { isSalesLeader, visibilityOf, type Actor } from '../services/leadAccess.js';
import type { LeadView, LeadViewBuilder } from '../services/leadViews.js';

export class ListLeadsUseCase {
  constructor(
    private readonly leads: LeadRepositoryPort,
    private readonly views: LeadViewBuilder,
    private readonly stuckDays: () => Promise<number>,
    private readonly clock: BusinessClock,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    actor: Actor,
    query: ListLeadsQueryDto,
  ): Promise<{ items: LeadView[]; total: number }> {
    // Everyone else sees the leads they are on; a department head also their stages.
    const v = visibilityOf(actor);
    let assignedToId: string | null | undefined;
    if (query.assignedTo === 'me') assignedToId = actor.id;
    // Someone who sees only their own leads cannot widen that by asking for another owner's.
    // A Sales leader asking for the unassigned leads sees them all (that is how they hand them out).
    else if (!v.all && query.assignedTo === 'unassigned' && isSalesLeader(actor)) assignedToId = null;
    else if (!v.all) assignedToId = undefined;
    else if (query.assignedTo === 'unassigned') assignedToId = null;
    else assignedToId = query.assignedTo;

    const { items, total } = await this.leads.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status,
      source: query.source,
      product: query.product,
      assignedToId,
      memberId: v.all || assignedToId === null ? undefined : v.memberId,
      orStatuses: v.all || assignedToId === null || !v.orStatuses ? undefined : [...v.orStatuses],
      stuckBefore:
        query.stuck === true
          ? new Date(this.now().getTime() - (await this.stuckDays()) * 86_400_000)
          : undefined,
      excludeLost: query.excludeLost === true && !query.status ? true : undefined,
      // Due means any time up to the end of today where the business is.
      followUpBefore:
        query.followUpDue === true
          ? this.clock.at(addDays(this.clock.dateOf(this.now()), 1), '00:00')
          : undefined,
    });
    return { items: await this.views.build(items), total };
  }
}
