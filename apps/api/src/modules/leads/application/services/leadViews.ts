import type { LeadTeamPart } from '@vastu/contracts';
import type { Lead } from '../../domain/lead.entity.js';
import { isStuck } from '../../domain/lead.entity.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import { SWITCHED_ROLES, type TeamLeadSwitch } from './leadAccess.js';

export interface LeadView {
  lead: Lead;
  assigneeName: string | null;
  isStuck: boolean;
  estimators: Array<{ id: string; name: string; lead: boolean }>;
  team: Array<{ id: string; name: string; role: string; part: LeadTeamPart }>;
  teamLeadsCannotAssign: string[];
  winOpensProjects: boolean;
}

/** Adds the assignee's name and the computed `isStuck` flag to leads. */
export class LeadViewBuilder {
  constructor(
    private readonly directory: UserDirectoryPort,
    /** Read per call, so an Admin's change to the setting applies at once. */
    private readonly stuckDays: () => Promise<number>,
    private readonly now: () => Date = () => new Date(),
    private readonly teamLeadSwitch: TeamLeadSwitch = async () => true,
    /** The Admin's "create a project when a lead is won" setting. */
    private readonly autoCreateProjects: () => Promise<boolean> = async () => true,
  ) {}

  async build(leads: Lead[]): Promise<LeadView[]> {
    const ids = [
      ...new Set(
        leads
          .flatMap((l) => [l.assignedToId, ...l.estimatorIds, ...l.members.map((m) => m.userId)])
          .filter((id): id is string => id !== null),
      ),
    ];
    const people = await this.directory.find(ids);
    const names = new Map(people.map((u) => [u.id, u.name]));
    const roles = new Map(people.map((u) => [u.id, u.role as string]));
    const now = this.now();
    const stuckDays = await this.stuckDays();
    const switches = await Promise.all(SWITCHED_ROLES.map((r) => this.teamLeadSwitch(r)));
    const teamLeadsCannotAssign = SWITCHED_ROLES.filter((_, i) => !switches[i]);
    const autoCreate = await this.autoCreateProjects();
    return leads.map((lead) => ({
      lead,
      // The same rule as the status change: a first win, or a customer who started again.
      winOpensProjects:
        autoCreate &&
        lead.status !== 'WON' &&
        (lead.customerId === null || lead.newProjectRequested === true),
      assigneeName: lead.assignedToId ? (names.get(lead.assignedToId) ?? null) : null,
      isStuck: isStuck(lead, stuckDays, now),
      teamLeadsCannotAssign,
      estimators: lead.estimatorIds
        .filter((id) => names.has(id))
        .map((id) => ({ id, name: names.get(id)!, lead: id === lead.estimatorLeadId }))
        .sort((a, b) => Number(b.lead) - Number(a.lead)),
      team: lead.members
        .filter((m) => names.has(m.userId))
        .map((m) => ({
          id: m.userId,
          name: names.get(m.userId)!,
          role: roles.get(m.userId) ?? '',
          part: m.part,
        })),
    }));
  }
}

/** id → name for the people who appear on calls, visits and the timeline. */
export async function nameMap(
  directory: UserDirectoryPort,
  ids: Array<string | null>,
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => id !== null))];
  return new Map((await directory.find(unique)).map((u) => [u.id, u.name]));
}
