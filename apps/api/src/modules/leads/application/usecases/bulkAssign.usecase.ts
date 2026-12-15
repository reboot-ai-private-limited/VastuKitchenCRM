import type { BulkAssignLeadsBodyDto, BulkAssignLeadsResultDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { LeadEventsPort } from '../../domain/leadEvents.port.js';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import { isSalesLeader, mayHandOver, type Actor } from '../services/leadAccess.js';

/** Only Admin and Sales leaders hand leads out; everyone else has no say in who owns a lead. */
export const canAssign = (actor: Actor): boolean => actor.role === 'ADMIN' || isSalesLeader(actor);

/** Giving several leads to one sales person at once. */
export class BulkAssignLeadsUseCase {
  constructor(
    private readonly leads: LeadRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly events: LeadEventsPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Active sales people: who a lead can be handed to. */
  async salespeople(actor: Actor): Promise<Array<{ id: string; name: string }>> {
    if (!canAssign(actor)) throw AppError.forbidden();
    return ((await this.directory.activeStaffWithRole?.('SALES')) ?? []).map((u) => ({
      id: u.id,
      name: u.name,
    }));
  }

  async assign(actor: Actor, input: BulkAssignLeadsBodyDto): Promise<BulkAssignLeadsResultDto> {
    if (!canAssign(actor)) throw AppError.forbidden();
    const [user] = await this.directory.find([input.userId]);
    if (!user || user.role !== 'SALES' || user.active === false) {
      throw AppError.badRequest('Leads can only be assigned to an active sales person.', [
        { path: ['userId'], message: 'Not an active sales user' },
      ]);
    }
    const ids = [...new Set(input.leadIds)];
    let assigned = 0;
    for (const id of ids) {
      const lead = await this.leads.findById(id);
      // Skipped: gone, not theirs to hand out, or already with this person.
      if (!lead || !mayHandOver(actor, lead) || lead.assignedToId === user.id) continue;
      const from = lead.assignedToId;
      const updated = await this.leads.update(id, { assignedToId: user.id });
      if (!updated) continue;
      await this.activities.add({
        leadId: id,
        type: 'ASSIGNED',
        byUserId: actor.id,
        at: this.now(),
        data: { from, to: user.id, toName: user.name },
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
    return { assigned, skipped: ids.length - assigned };
  }
}
