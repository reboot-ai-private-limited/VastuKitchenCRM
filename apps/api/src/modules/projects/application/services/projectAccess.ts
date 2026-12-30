import {
  AFTER_CLEARANCE_ROLES,
  OVERSEEING_HEAD_ROLES,
  type PostVisibility,
  type ProjectStage,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { scopeFor } from '@/shared/access/scope.js';
import type { ActorRef, LeadsGatewayPort, ProjectRepositoryPort } from '../../domain/ports.js';
import type { Project } from '../../domain/project.entity.js';

/**
 * What the caller IS in relation to one project — derived from the data (is this their project?),
 * never from a role name. That is what lets an Office person or an Accountant be added as a
 * member without any code knowing about their role.
 */
export interface Viewer {
  actor: ActorRef;
  /** True only for ADMIN (may delete anyone's posts/comments/docs). */
  isAdmin: boolean;
  /** Sees every project (ADMIN or role granted `projects` scope ALL, e.g. Design Team Lead). */
  seesAll: boolean;
  /** The project's customer: sees and writes the CLIENT tab only. */
  isCustomer: boolean;
  isMember: boolean;
  assignedSales?: boolean;
}

export interface Access {
  project: Project;
  viewer: Viewer;
}

/** Stages a department head oversees: everything past design. */
export const OVERSEEN_STAGES: ProjectStage[] = ['PRODUCTION', 'SITE', 'CLOSED'];

/** Dispatch / Installation before the payment is cleared: the project is not theirs yet. */
export const waitsForClearance = (project: Project, actor: ActorRef): boolean =>
  AFTER_CLEARANCE_ROLES.includes(actor.role) && project.paymentClearedAt === null;

/** A department head (Factory GM, Accounts head…) overseeing a project past design. */
export const isOverseeingHead = (project: Project, actor: ActorRef): boolean =>
  actor.isLead === true &&
  OVERSEEING_HEAD_ROLES.includes(actor.role) &&
  OVERSEEN_STAGES.includes(project.stage);

export function viewerOf(project: Project, actor: ActorRef, salesLeads: readonly string[] = []): Viewer {
  const assignedSales = actor.role === 'SALES' && !!project.leadId && salesLeads.includes(project.leadId);
  // Pending Dispatch/Installation people are not in `memberIds` until clearance, so only a
  // department head needs the clearance check here.
  const head = isOverseeingHead(project, actor) && !waitsForClearance(project, actor);
  return {
    actor,
    isAdmin: actor.role === 'ADMIN',
    seesAll: scopeFor(actor, 'projects') === 'all',
    isCustomer: actor.id === project.customerId,
    isMember: project.memberIds.includes(actor.id) || head || assignedSales,
    assignedSales,
  };
}

/** The tabs this viewer may read. The customer never sees TEAM. */
export function visibleTabs(viewer: Viewer): PostVisibility[] {
  return viewer.isCustomer ? ['CLIENT'] : ['CLIENT', 'TEAM'];
}

export class ProjectAccess {
  constructor(
    private readonly projects: ProjectRepositoryPort,
    private readonly leads: LeadsGatewayPort,
  ) {}

  async viewer(project: Project, actor: ActorRef): Promise<Viewer> {
    const ids = actor.role === 'SALES' && project.leadId ? await this.leads.salesLeadIds(actor, [project.leadId]) : [];
    return viewerOf(project, actor, ids);
  }

  async salesLeads(actor: ActorRef, projects: Project[]) {
    return this.leads.salesLeadIds(actor, projects.flatMap((p) => p.leadId ? [p.leadId] : []));
  }

  /** For the feed, comments, uploads: the Admin, someone with all-project scope, a member, or the customer. Anyone else: NOT FOUND. */
  async loadAsMember(id: string, actor: ActorRef): Promise<Access> {
    const project = await this.projects.findById(id);
    if (!project) throw AppError.notFound('Project not found.');
    const viewer = await this.viewer(project, actor);
    if (!viewer.isAdmin && !viewer.seesAll && !viewer.isMember && !viewer.isCustomer) {
      throw AppError.notFound('Project not found.');
    }
    return { project, viewer };
  }

  /**
   * For the read-only summary and the lead journey: everyone above, plus anyone who may access the
   * project's lead (the Sales person who owns it). They get the summary, never the feeds.
   */
  async loadForSummary(id: string, actor: ActorRef): Promise<Access> {
    const project = await this.projects.findById(id);
    if (!project) throw AppError.notFound('Project not found.');
    const viewer = await this.viewer(project, actor);
    if (viewer.isAdmin || viewer.seesAll || viewer.isMember || viewer.isCustomer) {
      return { project, viewer };
    }
    if (project.leadId && (await this.leads.canAccess(actor, project.leadId)))
      return { project, viewer };
    throw AppError.notFound('Project not found.');
  }
}
