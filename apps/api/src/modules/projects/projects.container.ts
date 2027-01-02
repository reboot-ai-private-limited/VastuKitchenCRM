import type { Router } from 'express';
import type { TimelineItemDto } from '@vastu/contracts';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { NotificationsPublicContract } from '@/modules/notifications/notifications.public.js';
import type { ProposalsPublicContract } from '@/modules/proposals/proposals.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { EventBus } from '@/shared/events/appEvents.js';
import { withOperationIdempotency } from '@/shared/idempotency/operationIdempotency.js';
import { buildProjectPostRagDoc } from '@/shared/rag/ragDocuments.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FeedViewBuilder } from './application/services/feedViews.js';
import { ProjectAccess } from './application/services/projectAccess.js';
import { ProjectAlerts } from './application/services/projectAlerts.js';
import { ProjectViewBuilder } from './application/services/projectViews.js';
import {
  HandoverReviewUseCases,
  HandoverRules,
  SalesOwnerJoins,
} from './application/usecases/review.usecases.js';
import {
  ApprovePostUseCase,
  CreateCommentUseCase,
  CreatePostUseCase,
  DeleteCommentUseCase,
  DeletePostUseCase,
  GetJourneyUseCase,
  ListCommentsUseCase,
  ListPostsUseCase,
  SignUploadUseCase,
} from './application/usecases/feed.usecases.js';
import {
  GetTimelineUseCase,
  ProjectContractUseCases,
} from './application/usecases/timeline.usecases.js';
import {
  ChangeDesignStageUseCase,
  ChangeStageUseCase,
  CloseProjectUseCase,
  CreateProjectFromWonLeadUseCase,
  CreateProjectUseCase,
  GetProjectUseCase,
  ListProjectsUseCase,
  SetMembersUseCase,
  SetTeamUseCase,
  AddToTeamUseCase,
  TeamCandidatesUseCase,
  UpdateProjectUseCase,
} from './application/usecases/projects.usecases.js';
import {
  IdentityUserDirectory,
  LeadsGateway,
  NotificationsAlertSender,
  ProposalsGateway,
  SettingsGateway,
} from './infrastructure/gateways.adapter.js';
import { MongoActivityRepository } from './infrastructure/mongoActivity.adapter.js';
import { MongoCommentRepository } from './infrastructure/mongoComment.adapter.js';
import { MongoProjectInsights } from './infrastructure/mongoInsights.adapter.js';
import { MongoPostRepository } from './infrastructure/mongoPost.adapter.js';
import { MongoProjectRepository } from './infrastructure/mongoProject.adapter.js';
import * as c from './interface/projects.controller.js';
import { toPostDto, toProjectDto, toTimelineItemDto } from './interface/projects.mapper.js';
import { buildProjectsRouter } from './interface/projects.route.js';
import type { ProjectsPublicContract } from './projects.public.js';

export interface ProjectsContainer {
  contract: ProjectsPublicContract;
  buildRouter: () => Router;
}

export interface ProjectsDeps {
  salesReports: (managerId: string) => Promise<string[]>;
  /** Other modules' public contracts: the only ways projects reaches them. */
  leads: LeadsPublicContract;
  proposals: ProposalsPublicContract;
  identity: IdentityPublicContract;
  notifications: NotificationsPublicContract;
  settings: SettingsPublicContract;
  storage: StoragePort;
  events?: EventBus;
}

export function buildProjectsContainer(deps: ProjectsDeps): ProjectsContainer {
  // 1. Adapters
  const projects = new MongoProjectRepository();
  const update = projects.update.bind(projects);
  projects.update = async (id, patch) => {
    const project = await update(id, patch);
    if (project && patch.designStage === 'APPROVED')
      deps.events?.emit('project.designApproved', { projectId: id });
    return project;
  };
  const announce = (project: { id: string; createdById: string | null }) => {
    if (project.createdById)
      deps.events?.emit('project.created', {
        projectId: project.id,
        byUserId: project.createdById,
      });
  };
  // Both ways a project is made, so no use case has to remember to say so.
  const create = projects.create.bind(projects);
  const createFromWonLead = projects.createFromWonLead.bind(projects);
  projects.create = async (input) => {
    const project = await create(input);
    announce(project);
    return project;
  };
  projects.createFromWonLead = async (input) => {
    const result = await createFromWonLead(input);
    if (result.created) announce(result.project);
    return result;
  };
  const rawPosts = new MongoPostRepository();
  const rawComments = new MongoCommentRepository();
  const activities = new MongoActivityRepository();
  const insights = new MongoProjectInsights();
  const leads = new LeadsGateway(deps.leads, deps.salesReports);
  const proposals = new ProposalsGateway(deps.proposals);
  const directory = new IdentityUserDirectory(deps.identity);
  const sender = new NotificationsAlertSender(deps.notifications);

  const emitPostRagById = async (postId: string) => {
    if (!deps.events) return;
    const post = await rawPosts.findById(postId);
    if (!post) return;
    const [proj, postComments] = await Promise.all([
      projects.findById(post.projectId),
      rawComments.listByPost(postId),
    ]);
    deps.events.emit(
      'rag.documentChanged',
      buildProjectPostRagDoc({
        id: post.id,
        projectId: post.projectId,
        projectName: proj?.name ?? null,
        visibility: post.visibility,
        kind: post.kind,
        text: post.text,
        imageCount: post.images.length,
        approved: post.approvedAt !== null,
        comments: postComments.map((cm) => cm.text ?? '').filter(Boolean),
      }),
    );
  };

  const posts: typeof rawPosts = {
    create: async (input) => {
      const created = await rawPosts.create(input);
      void emitPostRagById(created.id);
      return created;
    },
    findById: (id) => rawPosts.findById(id),
    softDelete: async (id) => {
      const deleted = await rawPosts.softDelete(id);
      if (deleted) {
        deps.events?.emit('rag.documentDeleted', { sourceType: 'PROJECT_POST', entityId: id });
      }
      return deleted;
    },
    list: (q) => rawPosts.list(q),
    approve: async (id, byId, at) => {
      const approved = await rawPosts.approve(id, byId, at);
      if (approved) void emitPostRagById(id);
      return approved;
    },
    hasFinalDelivery: (projectId) => rawPosts.hasFinalDelivery(projectId),
    adjustCommentCount: (id, delta) => rawPosts.adjustCommentCount(id, delta),
  };

  const comments: typeof rawComments = {
    create: async (input) => {
      const created = await rawComments.create(input);
      void emitPostRagById(created.postId);
      return created;
    },
    findById: (id) => rawComments.findById(id),
    softDelete: async (id) => {
      const target = await rawComments.findById(id);
      const deleted = await rawComments.softDelete(id);
      if (deleted && target) void emitPostRagById(target.postId);
      return deleted;
    },
    listByPost: (postId) => rawComments.listByPost(postId),
    recentByPosts: (postIds, n) => rawComments.recentByPosts(postIds, n),
  };

  // 2. Services and use cases, depending only on ports
  const access = new ProjectAccess(projects, leads);
  const alerts = new ProjectAlerts(sender, directory);
  const projectViews = new ProjectViewBuilder(directory);
  const feedViews = new FeedViewBuilder(directory, comments, deps.storage);

  const handover = new HandoverRules(leads, directory);
  const salesOwner = new SalesOwnerJoins(projects, handover);
  const addToTeam = new AddToTeamUseCase(projects, directory, alerts);
  const settings = new SettingsGateway(deps.settings);
  const review = new HandoverReviewUseCases(
    access,
    projects,
    activities,
    directory,
    settings,
    deps.storage,
    handover,
  );
  const contractUseCases = new ProjectContractUseCases(
    access,
    projects,
    activities,
    directory,
    deps.storage,
    (projectId) => salesOwner.join(projectId),
  );
  const createProject = new CreateProjectUseCase(
    projects,
    leads,
    proposals,
    directory,
    alerts,
    projectViews,
    (projectId) => salesOwner.join(projectId),
  );
  const listProjects = new ListProjectsUseCase(projects, leads, projectViews);
  const getProject = new GetProjectUseCase(access, projectViews);
  const updateProject = new UpdateProjectUseCase(access, projects, projectViews);
  const changeDesignStage = new ChangeDesignStageUseCase(access, projects, projectViews);
  const listPosts = new ListPostsUseCase(access, posts, feedViews);
  const createPost = new CreatePostUseCase(
    access,
    posts,
    deps.storage,
    alerts,
    directory,
    feedViews,
  );
  const closeProject = new CloseProjectUseCase(
    access,
    projects,
    posts,
    leads,
    alerts,
    projectViews,
    handover,
    activities,
  );
  const fromWonLead = new CreateProjectFromWonLeadUseCase(
    projects,
    leads,
    proposals,
    settings,
    alerts,
    (projectId) => salesOwner.join(projectId),
  );

  return {
    contract: {
      createFromWonLead: (event) => fromWonLead.execute(event),
      getCustomerProjects: async (ids) =>
        (await projects.findByCustomerIds(ids)).map((p) => ({
          id: p.id,
          name: p.name,
          orderNumber: p.orderNumber ?? null,
          customerId: p.customerId,
          stage: p.stage,
          createdAt: p.createdAt,
        })),
      countByStage: () => insights.countByStage(),
      feedActivitySummary: (from, to) => insights.feedActivityByUser(from, to),
      recentCustomerActivity: (limit) => insights.recentCustomerActivity(limit),
      getMembership: (actor, projectId) => contractUseCases.getMembership(actor, projectId),
      getProjectAccess: (actor, projectId) => contractUseCases.getProjectAccess(actor, projectId),
      getProjectBasics: (projectId) => contractUseCases.basics(projectId),
      getProjectNames: (ids) => contractUseCases.names(ids),
      recordActivity: (projectId, activity) => contractUseCases.recordActivity(projectId, activity),
      todoActivity: async (projectId, todoId) =>
        (await contractUseCases.todoActivity(projectId, todoId)).map(
          (e) => (toTimelineItemDto(e) as Extract<TimelineItemDto, { kind: 'ACTIVITY' }>).activity,
        ),
      filterAccessible: (actor, ids) => contractUseCases.filterAccessible(actor, ids),
      setStageFromOps: (projectId, stage) => contractUseCases.setStageFromOps(projectId, stage),
      setDesignNotNeeded: async (projectId, notNeeded) => {
        const project = await projects.findById(projectId);
        if (!project || project.stage === 'CLOSED' || project.designStage === 'APPROVED') return;
        await projects.update(projectId, {
          designStage: notNeeded ? 'NOT_NEEDED' : 'NOT_STARTED',
        });
      },
      setDesignProgress: async (projectId, designStage) => {
        const project = await projects.findById(projectId);
        if (!project || project.stage === 'CLOSED') return;
        if (project.designStage === 'APPROVED' || project.designStage === 'NOT_NEEDED') return;
        await projects.update(projectId, { designStage });
      },
      markPaymentCleared: (projectId) => contractUseCases.markPaymentCleared(projectId),
      setStep: (projectId, step, late) => contractUseCases.setStep(projectId, step, late),
      joinSalesOwner: (projectId) => salesOwner.join(projectId),
      addToDepartmentTeam: (projectId, userId, byId) => addToTeam.execute(projectId, userId, byId),
      salesOwnerChanged: (leadId) => salesOwner.leadReassigned(leadId),
      setValue: (projectId, value) => contractUseCases.setValue(projectId, value),
      closeProject: async (actor, projectId) => {
        await closeProject.execute(actor, projectId);
      },
      listAccessibleIds: async (actor) => {
        const ids: string[] = [];
        const pageSize = 200;
        for (let page = 1; ; page++) {
          const res = await listProjects.execute(actor, { page, pageSize });
          for (const p of res.items) ids.push(p.project.id);
          if (res.items.length === 0 || page * pageSize >= res.total) break;
        }
        return ids;
      },
      listProjects: async (actor, query) => {
        const { items, total } = await listProjects.execute(actor, query);
        return {
          items: items.map((v) => toProjectDto(v, actor)),
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        };
      },
      createProject: (actor, body, opts) =>
        withOperationIdempotency(
          'projects.createProject',
          actor.id,
          opts?.idempotencyKey,
          async () => toProjectDto(await createProject.execute(actor, body), actor),
        ),
      getProject: async (actor, projectId) =>
        toProjectDto(await getProject.execute(actor, projectId), actor),
      updateProject: async (actor, projectId, body) =>
        toProjectDto(await updateProject.execute(actor, projectId, body), actor),
      changeDesignStage: async (actor, projectId, designStage) =>
        toProjectDto(await changeDesignStage.execute(actor, projectId, designStage), actor),
      listPosts: async (actor, projectId, query) => {
        const { items, nextCursor } = await listPosts.execute(actor, projectId, query);
        return { items: items.map(toPostDto), nextCursor };
      },
      createPost: (actor, projectId, body, opts) =>
        withOperationIdempotency('projects.createPost', actor.id, opts?.idempotencyKey, async () =>
          toPostDto(await createPost.execute(actor, projectId, body)),
        ),
    },
    buildRouter: () =>
      buildProjectsRouter({
        create: c.makeCreateProject(createProject),
        list: c.makeListProjects(listProjects),
        get: c.makeGetProject(getProject),
        update: c.makeUpdateProject(updateProject),
        setTeam: c.makeSetTeam(new SetTeamUseCase(access, projects, directory, alerts, projectViews)),
        teamCandidates: c.makeTeamCandidates(new TeamCandidatesUseCase(directory, access)),
        setMembers: c.makeSetMembers(
          new SetMembersUseCase(access, projects, directory, alerts, projectViews),
        ),
        changeStage: c.makeChangeStage(new ChangeStageUseCase(access, projects, projectViews)),
        changeDesignStage: c.makeChangeDesignStage(changeDesignStage),
        close: c.makeCloseProject(closeProject),
        review: c.makeGetReview(review),
        reviewShared: c.makeShareReview(review),
        reviewDone: c.makeReviewDone(review),
        reviewWaive: c.makeWaiveReview(review),
        journey: c.makeJourney(new GetJourneyUseCase(access, leads)),
        signUpload: c.makeSignUpload(new SignUploadUseCase(access, deps.storage)),
        timeline: c.makeTimeline(
          new GetTimelineUseCase(access, posts, activities, directory, feedViews, deps.storage),
        ),
        listPosts: c.makeListPosts(listPosts),
        createPost: c.makeCreatePost(createPost),
        deletePost: c.makeDeletePost(new DeletePostUseCase(access, posts)),
        approvePost: c.makeApprovePost(
          new ApprovePostUseCase(access, posts),
        ),
        listComments: c.makeListComments(
          new ListCommentsUseCase(access, posts, comments, feedViews),
        ),
        createComment: c.makeCreateComment(
          new CreateCommentUseCase(
            access,
            posts,
            comments,
            alerts,
            directory,
            feedViews,
            deps.storage,
          ),
        ),
        deleteComment: c.makeDeleteComment(new DeleteCommentUseCase(access, posts, comments)),
      }),
  };
}
