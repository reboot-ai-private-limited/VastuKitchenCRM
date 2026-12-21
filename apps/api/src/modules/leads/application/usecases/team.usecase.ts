import {
  PART_ROLE,
  STAFF_ROLES,
  type AddLeadMemberBodyDto,
  type LeadTeamPart,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { Lead, LeadMember } from '../../domain/lead.entity.js';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadEventsPort } from '../../domain/leadEvents.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { DirectoryUser, UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { Actor, LeadAccess } from '../services/leadAccess.js';
import type { LeadProgress } from '../services/leadProgress.js';
import type { LeadView, LeadViewBuilder } from '../services/leadViews.js';

/**
 * Who may put someone on a lead or take them off: an Admin, the lead's owner, the Sales leader,
 * or a department lead for their own people.
 */
function mayManage(actor: Actor, lead: Lead, person: { role: string }): boolean {
  if (actor.role === 'ADMIN' || lead.assignedToId === actor.id) return true;
  if (actor.isLead && actor.role === 'SALES') return true;
  return actor.isLead === true && actor.role === person.role;
}

const fitsPart = (part: LeadTeamPart, role: string) =>
  part === 'OTHER'
    ? (STAFF_ROLES as readonly string[]).includes(role) && role !== 'ADMIN'
    : PART_ROLE[part] === role;

export class LeadTeamUseCase {
  constructor(
    private readonly access: LeadAccess,
    private readonly leads: LeadRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly events: LeadEventsPort,
    private readonly views: LeadViewBuilder,
    private readonly now: () => Date = () => new Date(),
    private readonly progress?: LeadProgress,
  ) {}

  async add(actor: Actor, leadId: string, input: AddLeadMemberBodyDto): Promise<LeadView> {
    const lead = await this.access.load(leadId, actor);
    const [person] = await this.directory.find([input.userId]);
    if (!person || person.active === false || !fitsPart(input.part, person.role))
      throw AppError.badRequest('Choose an active person from that department.', [
        { path: ['userId'], message: 'Not someone who can do this part' },
      ]);
    if (!(await this.mayStaff(actor, lead, person)))
      throw AppError.forbidden('Only the owner, an Admin or their department lead can add them.');
    return this.put(actor, lead, person, input.part);
  }

  /** Also used by "Measurement scheduled", which names who measures. */
  async put(
    actor: Actor,
    lead: Lead,
    person: DirectoryUser,
    part: LeadTeamPart,
  ): Promise<LeadView> {
    const now = this.now();
    let patch: Partial<Lead>;
    // Estimators keep their own list: projects and alerts already read it.
    if (part === 'ESTIMATE') {
      if (lead.estimatorIds.includes(person.id)) return this.view(lead);
      patch = {
        estimatorIds: [...lead.estimatorIds, person.id],
        estimatorLeadId: lead.estimatorLeadId ?? person.id,
      };
    } else {
      if (lead.members.some((m) => m.userId === person.id && m.part === part))
        return this.view(lead);
      const rest = lead.members.filter((m) => m.userId !== person.id);
      const member: LeadMember = { userId: person.id, part, addedById: actor.id, addedAt: now };
      patch = { members: [...rest, member] };
    }
    const updated = await this.leads.update(lead.id, patch);
    if (!updated) throw AppError.notFound('Lead not found.');
    await this.activities.add({
      leadId: lead.id,
      type: 'TEAM_CHANGED',
      byUserId: actor.id,
      at: now,
      data: { added: person.name, part },
    });
    let current = updated;
    if (part === 'DESIGN' && this.progress)
      current = await this.progress.move(updated, 'DESIGN_IN_PROGRESS', {
        byUserId: actor.id,
        at: now,
        reason: `${person.name} added as designer`,
        forwardOnly: true,
      });
    if (part === 'ESTIMATE')
      this.events.leadEstimatorsAssigned?.({
        leadId: lead.id,
        leadName: lead.name,
        userIds: [person.id],
        byUserId: actor.id,
      });
    else if (person.id !== actor.id)
      this.events.leadTeamAdded?.({
        leadId: lead.id,
        leadName: lead.name,
        userId: person.id,
        part,
        byUserId: actor.id,
      });
    return this.view(current);
  }

  async remove(actor: Actor, leadId: string, userId: string): Promise<LeadView> {
    const lead = await this.access.load(leadId, actor);
    const [person] = await this.directory.find([userId]);
    const onTeam =
      lead.estimatorIds.includes(userId) || lead.members.some((m) => m.userId === userId);
    if (!onTeam) return this.view(lead);
    if (!(await this.mayStaff(actor, lead, person ?? { role: '' })))
      throw AppError.forbidden(
        'Only the owner, an Admin or their department lead can remove them.',
      );
    const estimatorIds = lead.estimatorIds.filter((id) => id !== userId);
    const updated = await this.leads.update(leadId, {
      members: lead.members.filter((m) => m.userId !== userId),
      estimatorIds,
      estimatorLeadId:
        lead.estimatorLeadId === userId ? (estimatorIds[0] ?? null) : lead.estimatorLeadId,
    });
    if (!updated) throw AppError.notFound('Lead not found.');
    await this.activities.add({
      leadId,
      type: 'TEAM_CHANGED',
      byUserId: actor.id,
      at: this.now(),
      data: { removed: person?.name ?? 'Someone' },
    });
    return this.view(updated);
  }

  /** Active people of the part's department (anyone on staff for OTHER), by name. */
  async candidates(actor: Actor, leadId: string, part: LeadTeamPart): Promise<DirectoryUser[]> {
    await this.access.load(leadId, actor);
    const roles = part === 'OTHER' ? STAFF_ROLES.filter((r) => r !== 'ADMIN') : [PART_ROLE[part]];
    const people = (
      await Promise.all(roles.map((r) => this.directory.activeStaffWithRole?.(r) ?? []))
    ).flat();
    return people.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** `mayManage`, less a team lead who is only that and has been switched off in Settings. */
  private async mayStaff(actor: Actor, lead: Lead, person: { role: string }): Promise<boolean> {
    if (!mayManage(actor, lead, person)) return false;
    if (actor.role === 'ADMIN' || lead.assignedToId === actor.id) return true;
    return this.access.mayStaffOwnTeam(actor);
  }

  private async view(lead: Lead): Promise<LeadView> {
    return (await this.views.build([lead]))[0]!;
  }
}
