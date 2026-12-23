import type { AssignOptionsDto, BulkAssignLeadsBodyDto, BulkAssignLeadsResultDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { LeadEventsPort } from '../../domain/leadEvents.port.js';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import { canOwnLead, isOpenOwned, isSalesLeader, LEAD_OWNER_ROLES, mayHandOver, type Actor } from '../services/leadAccess.js';

/** Only Admin and Sales leaders hand leads out; everyone else has no say in who owns a lead. */
export const canAssign = (actor: Actor): boolean => actor.role === 'ADMIN' || isSalesLeader(actor);

/** Giving several leads to one person at once. */
export class BulkAssignLeadsUseCase {
  constructor(
    private readonly leads: LeadRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly events: LeadEventsPort,
    private readonly now: () => Date = () => new Date(),
    private readonly leadersTakeUnassigned: () => Promise<boolean> = async () => true,
  ) {}

  /** Who a lead can be handed to, and whether this person deals with unassigned leads at all. */
  async options(actor: Actor): Promise<AssignOptionsDto> {
    if (!canAssign(actor)) throw AppError.forbidden();
    const people = await Promise.all(
      LEAD_OWNER_ROLES.map(async (r) => (await this.directory.activeStaffWithRole?.(r)) ?? []),
    );
    return {
      salespeople: people.flat().map((u) => ({ id: u.id, name: u.name })),
      seesUnassigned: actor.role === 'ADMIN' || (await this.leadersTakeUnassigned()),
    };
  }

  async assign(actor: Actor, input: BulkAssignLeadsBodyDto): Promise<BulkAssignLeadsResultDto> {
    if (!canAssign(actor)) throw AppError.forbidden();
    const [user] = await this.directory.find([input.userId]);
    if (!user || !canOwnLead(user.role) || user.active === false) {
      throw AppError.badRequest('Leads can only be assigned to an active sales person or Admin.', [
        { path: ['userId'], message: 'Not an active sales user or Admin' },
      ]);
    }
    const takeFree = await this.leadersTakeUnassigned();
    const ids = [...new Set(input.leadIds)];
    let assigned = 0;
    for (const id of ids) {
      const lead = await this.leads.findById(id);
      // Skipped: gone, not theirs to hand out, or already with this person.
      if (!lead || lead.assignedToId === user.id) continue;
      const [owner] = lead.assignedToId ? await this.directory.find([lead.assignedToId]) : [];
      if (!mayHandOver(actor, lead, takeFree, owner?.role)) continue;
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
        firstOwner: from === null && isOpenOwned(updated),
      });
      assigned += 1;
    }
    return { assigned, skipped: ids.length - assigned };
  }
}
