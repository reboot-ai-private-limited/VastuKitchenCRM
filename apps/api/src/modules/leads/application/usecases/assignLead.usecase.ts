import type { AssignLeadBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { LeadEventsPort } from '../../domain/leadEvents.port.js';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import { canOwnLead, isOpenOwned, mayHandOver, type Actor } from '../services/leadAccess.js';
import type { LeadView, LeadViewBuilder } from '../services/leadViews.js';

export class AssignLeadUseCase {
  constructor(
    private readonly leads: LeadRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly events: LeadEventsPort,
    private readonly views: LeadViewBuilder,
    private readonly now: () => Date = () => new Date(),
    private readonly leadersTakeUnassigned: () => Promise<boolean> = async () => true,
  ) {}

  async execute(actor: Actor, id: string, input: AssignLeadBodyDto): Promise<LeadView> {
    const lead = await this.leads.findById(id);
    if (!lead) throw AppError.notFound('Lead not found.');
    // Admin hands out anything. A Sales leader hands out unassigned leads and the ones on their
    // team. Other sales people cannot assign. Taking a lead away (unassigning) is Admin's.
    if (actor.role !== 'ADMIN') {
      const [owner] = lead.assignedToId ? await this.directory.find([lead.assignedToId]) : [];
      if (!mayHandOver(actor, lead, await this.leadersTakeUnassigned(), owner?.role)) throw AppError.notFound('Lead not found.');
      if (input.userId === null) throw AppError.forbidden('Only an Admin can unassign a lead.');
    }

    let assigneeName: string | null = null;
    if (input.userId !== null) {
      const [user] = await this.directory.find([input.userId]);
      if (!user || !canOwnLead(user.role) || user.active === false) {
        throw AppError.badRequest('Leads can only be assigned to an active sales person or Admin.', [
          { path: ['userId'], message: 'Not an active sales user or Admin' },
        ]);
      }
      assigneeName = user.name;
    }

    // Captured first: a repository may hand back a live object that the update below mutates.
    const previousAssigneeId = lead.assignedToId;
    const updated = await this.leads.update(id, { assignedToId: input.userId });
    if (!updated) throw AppError.notFound('Lead not found.');
    await this.activities.add({
      leadId: id,
      type: 'ASSIGNED',
      byUserId: actor.id,
      at: this.now(),
      data: { from: previousAssigneeId, to: input.userId, toName: assigneeName },
    });
    // Tell whoever listens (the new assignee gets a notification). Only on a real change.
    if (previousAssigneeId !== input.userId) {
      this.events.leadAssigned({
        leadId: id,
        leadName: updated.name,
        leadPhone: updated.phone,
        toUserId: input.userId,
        byUserId: actor.id,
        firstOwner: previousAssigneeId === null && isOpenOwned(updated),
      });
    }
    const [view] = await this.views.build([updated]);
    return view!;
  }
}
