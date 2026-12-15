import type {
  BulkAssignLeadsBodyDto,
  BulkAssignLeadsResultDto,
  LeadPoolQueryDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { LeadEventsPort } from '../../domain/leadEvents.port.js';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { Actor } from '../services/leadAccess.js';
import type { LeadView, LeadViewBuilder } from '../services/leadViews.js';

/** The Leads pool is for the Admin and Sales leaders only: nobody else sees unassigned leads. */
export const canUsePool = (actor: Actor): boolean =>
  actor.role === 'ADMIN' || (actor.role === 'SALES' && actor.isLead === true);

/** Unassigned leads, handed out to sales people in bulk. */
export class LeadPoolUseCase {
  constructor(
    private readonly leads: LeadRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly events: LeadEventsPort,
    private readonly views: LeadViewBuilder,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(
    actor: Actor,
    query: LeadPoolQueryDto,
  ): Promise<{ items: LeadView[]; total: number; salespeople: Array<{ id: string; name: string }> }> {
    if (!canUsePool(actor)) throw AppError.forbidden();
    const { items, total } = await this.leads.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      assignedToId: null,
      excludeLost: true,
    });
    const people = (await this.directory.activeStaffWithRole?.('SALES')) ?? [];
    return {
      items: await this.views.build(items),
      total,
      salespeople: people.map((u) => ({ id: u.id, name: u.name })),
    };
  }

  /** Active sales people: who a lead can be handed to. */
  async salespeople(actor: Actor): Promise<Array<{ id: string; name: string }>> {
    if (actor.role !== 'ADMIN' && actor.role !== 'SALES') throw AppError.forbidden();
    return ((await this.directory.activeStaffWithRole?.('SALES')) ?? []).map((u) => ({ id: u.id, name: u.name }));
  }

  async assign(actor: Actor, input: BulkAssignLeadsBodyDto): Promise<BulkAssignLeadsResultDto> {
    if (!canUsePool(actor)) throw AppError.forbidden();
    const [user] = await this.directory.find([input.userId]);
    if (!user || user.role !== 'SALES' || user.active === false) {
      throw AppError.badRequest('Leads can only be assigned to an active sales person.', [
        { path: ['userId'], message: 'Not an active sales user' },
      ]);
    }
    let assigned = 0;
    for (const id of new Set(input.leadIds)) {
      const lead = await this.leads.findById(id);
      // Only what is still in the pool: someone may have taken it a moment ago.
      if (!lead || lead.assignedToId !== null) continue;
      const updated = await this.leads.update(id, { assignedToId: user.id });
      if (!updated) continue;
      await this.activities.add({
        leadId: id,
        type: 'ASSIGNED',
        byUserId: actor.id,
        at: this.now(),
        data: { from: null, to: user.id, toName: user.name },
      });
      this.events.leadAssigned({
        leadId: id,
        leadName: updated.name,
        leadPhone: updated.phone,
        toUserId: user.id,
        byUserId: actor.id,
      });
      assigned += 1;
    }
    return { assigned, skipped: new Set(input.leadIds).size - assigned };
  }
}
