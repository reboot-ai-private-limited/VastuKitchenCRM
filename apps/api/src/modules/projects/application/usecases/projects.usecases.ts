import {
  AFTER_CLEARANCE_ROLES,
  OVERSEEING_HEAD_ROLES,
  type CreateProjectBodyDto,
  type ListProjectsQueryDto,
  type SetMembersBodyDto,
  type SetTeamBodyDto,
  type StaffRole,
  type UpdateProjectBodyDto,
} from '@vastu/contracts';
import { can } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import { scopeFor } from '@/shared/access/scope.js';
import type {
  ActivityRepositoryPort,
  ActorRef,
  LeadsGatewayPort,
  ProjectRepositoryPort,
  ProjectSettingsPort,
  PostRepositoryPort,
  ProposalsGatewayPort,
  UserDirectoryPort,
} from '../../domain/ports.js';
import { matchQuotes } from '../../domain/quoteMatch.js';
import type { Project } from '../../domain/project.entity.js';
import type { HandoverRules } from './review.usecases.js';
import type { ProjectAlerts } from '../services/projectAlerts.js';
import {
  OVERSEEN_STAGES,
  waitsForClearance,
  type ProjectAccess,
} from '../services/projectAccess.js';
import type { ProjectView, ProjectViewBuilder } from '../services/projectViews.js';

const one = async (views: ProjectViewBuilder, project: Project): Promise<ProjectView> =>
  (await views.build([project]))[0]!;

/** Manual creation (Admin): for an existing customer, or for a lead (its customer is found or created). */
export class CreateProjectUseCase {
  constructor(
    private readonly projects: ProjectRepositoryPort,
    private readonly leads: LeadsGatewayPort,
    private readonly proposals: ProposalsGatewayPort,
    private readonly directory: UserDirectoryPort,
    private readonly alerts: ProjectAlerts,
    private readonly views: ProjectViewBuilder,
    /** Puts the customer's sales person on the new project. */
    private readonly joinSales: (projectId: string) => Promise<unknown> = async () => null,
  ) {}

  async execute(actor: ActorRef, input: CreateProjectBodyDto): Promise<ProjectView> {
    let customerId: string;
    let leadId: string | null = null;

    if (input.leadId) {
      const lead = await this.leads.getLead(actor, input.leadId);
      // With no number there is nothing to find an account by: use the one the lead has.
      customerId =
        !lead.phone && lead.customerId
          ? lead.customerId
          : (await this.directory.ensureCustomer({ name: lead.name, phone: lead.phone })).id;
      leadId = lead.id;
    } else {
      const [customer] = await this.directory.find([input.customerId!]);
      if (!customer || customer.role !== 'CUSTOMER' || !customer.active) {
        throw AppError.badRequest('Choose an existing customer.', [
          { path: ['customerId'], message: 'Not an active customer' },
        ]);
      }
      customerId = customer.id;
    }

    const project = await this.projects.create({
      name: input.name,
      orderNumber: input.orderNumber ?? null,
      customerId,
      leadId,
      wonLeadId: null,
      siteAddress: input.siteAddress ?? null,
      value: input.value ?? (leadId ? await this.proposals.latestSentTotal(leadId) : null),
      stage: 'DESIGN',
      designStage: 'NOT_STARTED',
      projectTypeId: input.projectTypeId ?? null,
      designerId: null,
      memberIds: [],
      createdById: actor.id,
      closedAt: null,
    });

    if (leadId) {
      await this.proposals.markConverted(leadId, new Date());
      await this.leads.recordEvent(leadId, {
        type: 'PROJECT_CREATED',
        projectName: project.name,
        byUserId: actor.id,
      });
    }
    await this.joinSales(project.id);
    await this.alerts.projectCreated(project, actor.id);
    return one(this.views, (await this.projects.findById(project.id)) ?? project);
  }
}

/**
 * Reacts to `lead.won` (wired at the composition root), making the projects chosen by whoever won it.
 * The first win is IDEMPOTENT: one project carries the lead's `wonLeadId`, so a replayed event
 * creates nothing. When an existing customer's lead was started again (`again`), its win makes more
 * projects for the same customer and lead. Each takes its value from its own quotation.
 */
export class CreateProjectFromWonLeadUseCase {
  constructor(
    private readonly projects: ProjectRepositoryPort,
    private readonly leads: LeadsGatewayPort,
    private readonly proposals: ProposalsGatewayPort,
    private readonly settings: ProjectSettingsPort,
    private readonly alerts: ProjectAlerts,
    private readonly joinSales: (projectId: string) => Promise<unknown> = async () => null,
  ) {}

  async execute(event: {
    leadId: string;
    customerId: string;
    name: string;
    byUserId: string;
    again?: boolean;
    at?: Date;
    /** Empty: add the customer only. Left out: one project of `projectTypeId`. */
    projects?: Array<{
      siteAddress?: string | undefined;
      salesBrief?: import('@vastu/contracts').SalesBriefDto | undefined;
      projectTypeId: string | null;
      name: string | null;
      interestKeys: string[];
    }>;
    projectTypeId?: string;
  }): Promise<void> {
    // The Admin can switch automatic creation off (Settings). Then someone makes the project by hand.
    if (!(await this.settings.autoCreateOnWon())) {
      await this.alerts.leadWonWithoutProject(
        { leadId: event.leadId, name: event.name },
        event.byUserId,
      );
      return;
    }
    const wanted = event.projects ?? [
      { projectTypeId: event.projectTypeId ?? null, name: null, interestKeys: [] },
    ];
    if (wanted.length === 0) return;

    // The lead's estimators carry over: they prepare the final estimate / BOQ on the project.
    const est = await this.leads.estimatorsOf(event.leadId);
    const team = { memberIds: est.userIds, leadIds: est.leadId ? [est.leadId] : [] };
    const at = event.at ?? new Date();
    const quotes = matchQuotes(wanted, await this.proposals.quotesForWin(event.leadId, at));
    const earlier = event.again
      ? (await this.projects.findByCustomerIds([event.customerId])).length
      : 0;

    for (const [i, choice] of wanted.entries()) {
      const carriesWin = i === 0 && !event.again;
      const data = {
        name:
          choice.name ??
          `${event.name}'s project${event.again ? ` (${earlier + 1})` : ''}`,
        customerId: event.customerId,
        leadId: event.leadId,
        wonLeadId: carriesWin ? event.leadId : null,
        siteAddress: choice.siteAddress ?? null,
        ...(choice.salesBrief && { salesBrief: choice.salesBrief }),
        value: quotes[i]?.amount ?? null,
        stage: 'DESIGN' as const,
        designStage: 'NOT_STARTED' as const,
        projectTypeId: choice.projectTypeId,
        designerId: null,
        ...team,
        createdById: event.byUserId,
        closedAt: null,
      };
      let project;
      if (carriesWin) {
        const result = await this.projects.createFromWonLead({ ...data, wonLeadId: event.leadId });
        // Already handled: this event is a replay.
        if (!result.created) return;
        project = result.project;
      } else {
        project = await this.projects.create(data);
      }
      await this.joinSales(project.id);
      await this.leads.recordEvent(event.leadId, {
        type: 'PROJECT_CREATED',
        projectName: project.name,
        byUserId: event.byUserId,
      });
      await this.alerts.projectCreated(project);
    }
    await this.proposals.markConvertedIds(
      quotes.flatMap((q) => (q ? [q.id] : [])),
      at,
    );
  }
}

/**
 * Puts the people of ONE department on a project and names their team lead. The Admin manages any
 * department; a department head manages their own (the Factory GM staffs the factory). Dispatch and
 * Installation people added before the payment is cleared wait in `pendingMemberIds`.
 */
export class SetTeamUseCase {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly alerts: ProjectAlerts,
    private readonly views: ProjectViewBuilder,
  ) {}

  async execute(
    actor: ActorRef,
    id: string,
    dept: StaffRole,
    input: SetTeamBodyDto,
  ): Promise<ProjectView> {
    if (actor.role !== 'SALES' && !canManageTeam(actor, dept)) throw AppError.forbidden();
    const project = await this.projects.findById(id);
    if (!project) throw AppError.notFound('Project not found.');
    const viewer = await this.access.viewer(project, actor);
    if (!canManageTeam(actor, dept, viewer.assignedSales)) throw AppError.forbidden();
    const designHeadOnDesign =
      actor.role === 'DESIGNER' && actor.isLead === true && project.stage === 'DESIGN';
    if (
      waitsForClearance(project, actor) ||
      (!viewer.isAdmin && !viewer.seesAll && !viewer.isMember && !designHeadOnDesign)
    ) {
      throw AppError.notFound('Project not found.');
    }
    if (project.stage === 'CLOSED') throw AppError.conflict('This project is closed.');

    const userIds = [...new Set(input.userIds)];
    const users = await this.directory.find(userIds);
    for (const userId of userIds) {
      const u = users.find((x) => x.id === userId);
      if (!u || !u.active || u.role !== dept) {
        throw AppError.badRequest('Pick active people from this team.', [
          { path: ['userIds'], message: `${userId} is not an active member of this team` },
        ]);
      }
    }
    const lead = input.leadId ?? userIds[0] ?? null;
    if (lead && !userIds.includes(lead)) {
      throw AppError.badRequest('The team lead must be one of the people chosen.', [
        { path: ['leadId'], message: 'Not in the team' },
      ]);
    }

    // Whoever is on the project for this department now (joined or waiting) is replaced.
    const current = await this.directory.find([...project.memberIds, ...project.pendingMemberIds]);
    const old = new Set(current.filter((u) => u.role === dept).map((u) => u.id));
    const waiting = AFTER_CLEARANCE_ROLES.includes(dept) && project.paymentClearedAt === null;
    const memberIds = [
      ...project.memberIds.filter((m) => !old.has(m)),
      ...(waiting ? [] : userIds),
    ];
    const pendingMemberIds = [
      ...project.pendingMemberIds.filter((m) => !old.has(m)),
      ...(waiting ? userIds : []),
    ];
    const updated = await this.projects.update(id, {
      memberIds: [...new Set(memberIds)],
      pendingMemberIds: [...new Set(pendingMemberIds)],
      leadIds: [...project.leadIds.filter((l) => !old.has(l)), ...(lead ? [lead] : [])],
      ...(dept === 'DESIGNER' ? { designerId: lead } : {}),
    });
    if (!updated) throw AppError.notFound('Project not found.');

    // Waiting people hear nothing yet; they are told when the job is ready to dispatch.
    if (!waiting) {
      const before = new Set(project.memberIds);
      await this.alerts.membersAdded(
        updated,
        userIds.filter((u) => !before.has(u)),
        actor.id,
      );
    }
    return { ...await one(this.views, updated), assignedSales: viewer.assignedSales };
  }
}

/**
 * Puts one person on their department's team, replacing nobody. They lead it when it has no lead
 * yet. Dispatch / Installation wait for the payment like everyone else. No permission check: the
 * caller (to-do auto-assign and hand-over) has its own.
 */
export class AddToTeamUseCase {
  constructor(
    private readonly projects: ProjectRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly alerts: ProjectAlerts,
  ) {}

  async execute(projectId: string, userId: string, byId: string | null): Promise<void> {
    const project = await this.projects.findById(projectId);
    if (!project || project.stage === 'CLOSED') return;
    const [user] = await this.directory.find([userId]);
    if (!user || !user.active || user.role === 'CUSTOMER') return;

    const joined = project.memberIds.includes(userId);
    const queued = project.pendingMemberIds.includes(userId);
    const waiting =
      !joined &&
      (queued || (AFTER_CLEARANCE_ROLES.includes(user.role) && project.paymentClearedAt === null));
    const colleagues = await this.directory.find(project.leadIds);
    const hasLead = colleagues.some((u) => u.role === user.role);
    if ((joined || queued) && hasLead) return;

    const updated = await this.projects.update(projectId, {
      ...(joined || waiting ? {} : { memberIds: [...project.memberIds, userId] }),
      ...(!queued && waiting ? { pendingMemberIds: [...project.pendingMemberIds, userId] } : {}),
      ...(hasLead ? {} : { leadIds: [...project.leadIds, userId] }),
      ...(user.role === 'DESIGNER' && !hasLead && !project.designerId ? { designerId: userId } : {}),
    });
    if (updated && !joined && !queued && !waiting)
      await this.alerts.membersAdded(updated, [userId], byId ?? '');
  }
}

/** Who can be put on a project for one department (same rule as managing that team). */
export class TeamCandidatesUseCase {
  constructor(private readonly directory: UserDirectoryPort, private readonly access: ProjectAccess) {}

  async execute(actor: ActorRef, id: string, dept: StaffRole) {
    const sales = actor.role === 'SALES' ? await this.access.loadAsMember(id, actor) : undefined;
    if (!canManageTeam(actor, dept, sales?.viewer.assignedSales)) throw AppError.forbidden();
    if (sales?.project.stage === 'CLOSED') throw AppError.conflict('This project is closed.');
    return (await this.directory.activeStaffWithRole(dept)).map((u) => ({
      id: u.id,
      name: u.name,
      designation: u.designation,
    }));
  }
}

/** Sales may staff operational teams only on their assigned projects. */
export const canManageTeam = (actor: ActorRef, dept: StaffRole, assignedSales = false): boolean =>
  actor.role === 'SALES'
    ? assignedSales && can(actor.role, 'projects', 'EDIT') && !['ADMIN', 'HR', 'WORKER'].includes(dept)
    : actor.role === 'ADMIN' || (actor.isLead === true && actor.role === dept);

export class ListProjectsUseCase {
  constructor(
    private readonly projects: ProjectRepositoryPort,
    private readonly leads: LeadsGatewayPort,
    private readonly views: ProjectViewBuilder,
  ) {}

  async execute(
    actor: ActorRef,
    query: ListProjectsQueryDto,
  ): Promise<{ items: ProjectView[]; total: number }> {
    const isAdmin = scopeFor(actor, 'projects') === 'all';
    const head = actor.isLead === true && OVERSEEING_HEAD_ROLES.includes(actor.role);
    // Someone who may access the lead (the Admin, the Sales person who owns it) can list that
    // lead's projects as a summary. Everyone else sees only projects they belong to.
    const salesLeads = actor.role === 'SALES' ? await this.leads.salesLeadIds(actor) : [];
    const viaLead = query.leadId ? await this.leads.canAccess(actor, query.leadId) : false;

    const { items, total } = await this.projects.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      stage: query.stage,
      step: query.step,
      late: query.late,
      designStage: query.designStage,
      designerId: query.designerId,
      customerId: query.customerId,
      leadId: query.leadId,
      visibleTo: isAdmin || viaLead ? undefined : actor.id,
      orLeadIds: salesLeads,
      // A department head also follows every project past design.
      orInStages: head ? OVERSEEN_STAGES : undefined,
      // Dispatch / Installation never see a project before its payment is cleared.
      clearedOnly: AFTER_CLEARANCE_ROLES.includes(actor.role) || undefined,
    });
    const owned = new Set(salesLeads);
    const views = await this.views.build(items);
    for (const view of views) view.assignedSales = !!view.project.leadId && owned.has(view.project.leadId);
    return { items: views, total };
  }
}

export class GetProjectUseCase {
  constructor(
    private readonly access: ProjectAccess,
    private readonly views: ProjectViewBuilder,
  ) {}

  async execute(actor: ActorRef, id: string): Promise<ProjectView> {
    const { project, viewer } = await this.access.loadForSummary(id, actor);
    return { ...await one(this.views, project), assignedSales: viewer.assignedSales };
  }
}

export class UpdateProjectUseCase {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectRepositoryPort,
    private readonly views: ProjectViewBuilder,
  ) {}

  async execute(actor: ActorRef, id: string, input: UpdateProjectBodyDto): Promise<ProjectView> {
    const { project, viewer } = await this.access.loadAsMember(id, actor);
    if (!viewer.isAdmin && (!viewer.assignedSales || input.value !== undefined)) throw AppError.forbidden();
    if (!viewer.isAdmin && project.stage === 'CLOSED') throw AppError.conflict('This project is closed.');
    const updated = await this.projects.update(id, {
      ...(input.orderNumber !== undefined ? { orderNumber: input.orderNumber } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.siteAddress !== undefined ? { siteAddress: input.siteAddress } : {}),
      ...(input.value !== undefined ? { value: input.value } : {}),
    });
    if (!updated) throw AppError.notFound('Project not found.');
    return { ...await one(this.views, updated), assignedSales: viewer.assignedSales };
  }
}

/** Replaces the member list (Admin). Only active staff can be members; never a customer. */
export class SetMembersUseCase {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly alerts: ProjectAlerts,
    private readonly views: ProjectViewBuilder,
  ) {}

  async execute(actor: ActorRef, id: string, input: SetMembersBodyDto): Promise<ProjectView> {
    const { project } = await this.access.loadAsMember(id, actor);

    // The designer is always a member too.
    const wanted = [
      ...new Set([...input.memberIds, ...(input.designerId ? [input.designerId] : [])]),
    ];
    const found = await this.directory.find(wanted);
    const byId = new Map(found.map((u) => [u.id, u]));
    for (const userId of wanted) {
      const user = byId.get(userId);
      if (!user || !user.active || user.role === 'CUSTOMER') {
        throw AppError.badRequest('Members must be active staff.', [
          { path: ['memberIds'], message: `${userId} is not an active staff member` },
        ]);
      }
    }

    const previous = new Set(project.memberIds);
    // Anyone waiting for payment clearance keeps waiting: never in both lists at once.
    const pendingMemberIds = project.pendingMemberIds.filter((m) => wanted.includes(m));
    const updated = await this.projects.update(id, {
      memberIds: wanted.filter((m) => !pendingMemberIds.includes(m)),
      pendingMemberIds,
      designerId: input.designerId,
      // A team lead who is no longer on the project stops being one.
      leadIds: project.leadIds.filter((l) => wanted.includes(l)),
    });
    if (!updated) throw AppError.notFound('Project not found.');

    await this.alerts.membersAdded(
      updated,
      wanted.filter((m) => !previous.has(m)),
      actor.id,
    );
    return one(this.views, updated);
  }
}

export class ChangeStageUseCase {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectRepositoryPort,
    private readonly views: ProjectViewBuilder,
  ) {}

  /**
   * Reopens a closed project (the status is otherwise set automatically). Operations corrects the
   * exact step on its next change.
   */
  async execute(
    actor: ActorRef,
    id: string,
    stage: 'DESIGN' | 'PRODUCTION' | 'SITE',
  ): Promise<ProjectView> {
    await this.access.loadAsMember(id, actor);
    const step = stage === 'DESIGN' ? 'DESIGN' : stage === 'SITE' ? 'INSTALLATION' : 'FACTORY';
    const updated = await this.projects.update(id, {
      stage,
      step,
      stepLate: false,
      closedAt: null,
    });
    if (!updated) throw AppError.notFound('Project not found.');
    return one(this.views, updated);
  }
}

/**
 * Who may move (and approve) a project's design: besides the Admin, the Design team lead, the
 * project's lead designer, or any designer on its Design team.
 */
export function mayApproveDesign(
  project: Pick<Project, 'designerId' | 'memberIds'>,
  actor: ActorRef,
): boolean {
  if (actor.role === 'ADMIN') return true;
  if (actor.role !== 'DESIGNER') return project.designerId === actor.id;
  return (
    actor.isLead === true || project.designerId === actor.id || project.memberIds.includes(actor.id)
  );
}

export class ChangeDesignStageUseCase {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectRepositoryPort,
    private readonly views: ProjectViewBuilder,
  ) {}

  async execute(
    actor: ActorRef,
    id: string,
    designStage: Project['designStage'],
  ): Promise<ProjectView> {
    const { project, viewer } = await this.access.loadAsMember(id, actor);
    if (!viewer.isAdmin && !mayApproveDesign(project, actor)) throw AppError.forbidden();
    const updated = await this.projects.update(id, { designStage });
    if (!updated) throw AppError.notFound('Project not found.');
    return one(this.views, updated);
  }
}

/** Closing the deal needs the Final Delivery photo, as the business flow says. */
export class CloseProjectUseCase {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectRepositoryPort,
    private readonly posts: PostRepositoryPort,
    private readonly leads: LeadsGatewayPort,
    private readonly alerts: ProjectAlerts,
    private readonly views: ProjectViewBuilder,
    private readonly handover: HandoverRules,
    private readonly activities: ActivityRepositoryPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(actor: ActorRef, id: string): Promise<ProjectView> {
    const { project } = await this.access.loadAsMember(id, actor);
    if (project.stage === 'CLOSED') throw AppError.conflict('This project is already closed.');
    if (!(await this.posts.hasFinalDelivery(id))) {
      throw AppError.conflict('Add a Final Delivery post with photos before closing the project.');
    }
    await this.handover.assertMayClose(actor, project);

    const updated = await this.projects.update(id, {
      stage: 'CLOSED',
      step: 'HANDED_OVER',
      stepLate: false,
      closedAt: this.now(),
    });
    if (!updated) throw AppError.notFound('Project not found.');
    await this.activities.add({
      projectId: id,
      type: 'HANDED_OVER',
      actorId: actor.id,
      at: this.now(),
      data: {},
    });
    if (updated.leadId) {
      await this.leads.recordEvent(updated.leadId, {
        type: 'PROJECT_CLOSED',
        projectName: updated.name,
        byUserId: actor.id,
      });
    }
    await this.alerts.closed(updated, actor.id);
    return one(this.views, updated);
  }
}
