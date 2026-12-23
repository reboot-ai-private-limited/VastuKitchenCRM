import {
  DESIGN_VISIBLE_LEAD_STATUSES,
  LEAD_STATUSES,
  type LeadStatus,
  type RoleName,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { permission } from '@/shared/access/permissions.js';
import { scopeFor } from '@/shared/access/scope.js';
import type { Lead } from '../../domain/lead.entity.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';

export interface Actor {
  id: string;
  role: RoleName;
  /** Team leader / department head (ADR-0009 rev. 2). */
  isLead?: boolean | undefined;
}

const from = (s: LeadStatus) =>
  LEAD_STATUSES.slice(LEAD_STATUSES.indexOf(s)).filter(
    (x) => x !== 'LOST' && x !== 'INVALID_DATA' && x !== 'FOLLOW_UP',
  );

/** The stages a department lead oversees, so they can hand leads out to their people. */
const HEAD_STAGES: Partial<Record<RoleName, readonly LeadStatus[]>> = {
  MEASUREMENT: from('MEASUREMENT_SCHEDULED'),
  DESIGNER: DESIGN_VISIBLE_LEAD_STATUSES,
  ESTIMATION: DESIGN_VISIBLE_LEAD_STATUSES,
};

/** Departments whose team lead the Admin can switch off from assigning (Settings → Leads). */
export const SWITCHED_ROLES = ['MEASUREMENT', 'ESTIMATION'] as const;
export type SwitchedRole = (typeof SWITCHED_ROLES)[number];
export type TeamLeadSwitch = (role: SwitchedRole) => Promise<boolean>;

const isSwitched = (role: RoleName): role is SwitchedRole =>
  (SWITCHED_ROLES as readonly string[]).includes(role);

/** May this department lead put their own people on a lead? Design and the rest always may. */
export const teamLeadMayAssign = async (role: RoleName, on: TeamLeadSwitch): Promise<boolean> =>
  !isSwitched(role) || on(role);

/** A Measurement / Estimation lead whose switch is on sees every lead a sales person owns. */
export const seesOwnedLeads = async (actor: Actor, on: TeamLeadSwitch): Promise<boolean> =>
  actor.isLead === true && isSwitched(actor.role) && on(actor.role);

/** Leads a team lead can be handed early: owned, and not thrown out. */
export const isOpenOwned = (lead: { assignedToId: string | null; status: LeadStatus }): boolean =>
  lead.assignedToId !== null && lead.status !== 'LOST' && lead.status !== 'INVALID_DATA';

/** What an actor may see: everything, or the leads they are on (plus a head's stages). */
export type LeadVisibility =
  | { all: true }
  | { all: false; memberId: string; orStatuses?: readonly LeadStatus[]; orOwned?: boolean };

export function visibilityOf(actor: Actor, seesOwned = false): LeadVisibility {
  if (permission(actor.role, 'leads').level !== 'NONE' && scopeFor(actor, 'leads') === 'all')
    return { all: true };
  const stages = actor.isLead ? HEAD_STAGES[actor.role] : undefined;
  return {
    all: false,
    memberId: actor.id,
    ...(stages ? { orStatuses: stages } : {}),
    ...(seesOwned ? { orOwned: true } : {}),
  };
}

/** Owner, estimator or anyone on the team. */
export const isOnLead = (lead: Lead, userId: string): boolean =>
  lead.assignedToId === userId ||
  lead.estimatorIds.includes(userId) ||
  lead.members.some((m) => m.userId === userId);

/** Who a lead may belong to. */
export const LEAD_OWNER_ROLES = ['SALES', 'ADMIN'] as const;
export const canOwnLead = (role: string): boolean =>
  (LEAD_OWNER_ROLES as readonly string[]).includes(role);

/** A Sales leader (and Admin) hand out leads nobody owns yet. */
export const isSalesLeader = (actor: Actor): boolean => actor.role === 'SALES' && actor.isLead === true;

/**
 * Who may give this lead to someone: a Sales leader, for an unassigned lead, one on their team, or
 * one held by somebody outside Sales (Back office owns the customers it adds).
 */
export const mayHandOver = (
  actor: Actor,
  lead: Lead,
  leadersTakeUnassigned = true,
  ownerRole?: string,
): boolean =>
  actor.role === 'ADMIN' ||
  (isSalesLeader(actor) &&
    ((lead.assignedToId === null && leadersTakeUnassigned) ||
      (ownerRole !== undefined && !canOwnLead(ownerRole)) ||
      isOnLead(lead, actor.id)));

/**
 * Loads a lead the actor is allowed to touch. A lead outside the actor's scope is reported as
 * NOT FOUND, not forbidden, so ids of other people's leads cannot be probed.
 */
export class LeadAccess {
  constructor(
    private readonly leads: LeadRepositoryPort,
    /** The setting: may a Sales leader open the unassigned leads? */
    private readonly leadersSeeUnassigned: () => Promise<boolean> = async () => true,
    readonly teamLeadSwitch: TeamLeadSwitch = async () => true,
  ) {}

  /** False only for a team lead the Admin has switched off from assigning. */
  async mayStaffOwnTeam(actor: Actor): Promise<boolean> {
    return teamLeadMayAssign(actor.role, this.teamLeadSwitch);
  }

  async load(id: string, actor: Actor): Promise<Lead> {
    const lead = await this.leads.findById(id);
    if (!lead) throw AppError.notFound('Lead not found.');
    // A Sales leader sees the team's leads; the unassigned ones only while the setting allows.
    if (isSalesLeader(actor) && lead.assignedToId === null && !(await this.leadersSeeUnassigned()))
      throw AppError.notFound('Lead not found.');
    const v = visibilityOf(actor, await seesOwnedLeads(actor, this.teamLeadSwitch));
    if (
      v.all ||
      isOnLead(lead, actor.id) ||
      v.orStatuses?.includes(lead.status) ||
      (v.orOwned && isOpenOwned(lead))
    )
      return lead;
    throw AppError.notFound('Lead not found.');
  }
}
