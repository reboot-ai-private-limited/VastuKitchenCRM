import type { ListTimelineQueryDto, ProjectStep } from '@vastu/contracts';
import { viewerOf } from '../services/projectAccess.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { NewProjectActivity, ProjectActivity } from '../../domain/activity.entity.js';
import type {
  ActivityRepositoryPort,
  ActorRef,
  DirectoryUser,
  PostRepositoryPort,
  ProjectRepositoryPort,
  UserDirectoryPort,
} from '../../domain/ports.js';
import type { Post } from '../../domain/post.entity.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { activityFiles, type ActivityFilePreview } from '../services/activityFiles.js';
import type { FeedViewBuilder, PostView } from '../services/feedViews.js';
import type { ProjectAccess } from '../services/projectAccess.js';
import { visibleTabs } from '../services/projectAccess.js';

export type TimelineEntry =
  | { kind: 'POST'; at: Date; post: PostView }
  | {
      kind: 'ACTIVITY';
      at: Date;
      activity: ProjectActivity;
      actorName: string | null;
      files?: ActivityFilePreview[] | undefined;
    };

/**
 * ONE stream of posts and team activity (to-do created / completed …), newest first. The customer
 * gets posts only (their CLIENT tab); staff get both. Paged by a time cursor: each source is read
 * one row past the page, so anything beyond the first `limit` merged rows is known to exist.
 */
export class GetTimelineUseCase {
  constructor(
    private readonly access: ProjectAccess,
    private readonly posts: PostRepositoryPort,
    private readonly activities: ActivityRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly feedViews: FeedViewBuilder,
    private readonly storage?: StoragePort,
  ) {}

  async execute(
    actor: ActorRef,
    projectId: string,
    query: ListTimelineQueryDto,
  ): Promise<{ items: TimelineEntry[]; nextCursor: string | null }> {
    const { project, viewer } = await this.access.loadAsMember(projectId, actor);

    let before: Date | undefined;
    if (query.before !== undefined) {
      before = new Date(query.before);
      if (Number.isNaN(before.getTime())) {
        throw AppError.badRequest('The cursor is not valid.', [
          { path: ['before'], message: 'Not a valid cursor' },
        ]);
      }
    }
    const take = query.limit + 1;

    const [posts, activities] = await Promise.all([
      this.posts.list({ projectId, visibilities: visibleTabs(viewer), before, limit: take }),
      viewer.isCustomer
        ? Promise.resolve([])
        : this.activities.list({ projectId, before, limit: take }),
    ]);

    const merged = [
      ...posts.map((p) => ({ kind: 'POST' as const, at: p.createdAt, post: p })),
      ...activities.map((a) => ({ kind: 'ACTIVITY' as const, at: a.at, activity: a })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());

    const page = merged.slice(0, query.limit);
    const pagePosts = page.flatMap((m) => (m.kind === 'POST' ? [m.post as Post] : []));
    const postViews = new Map(
      (await this.feedViews.posts(project, viewer, pagePosts)).map((v) => [v.post.id, v]),
    );
    const names = new Map<string, DirectoryUser>(
      (
        await this.directory.find([
          ...new Set(
            page.flatMap((m) =>
              m.kind === 'ACTIVITY' && m.activity.actorId ? [m.activity.actorId] : [],
            ),
          ),
        ])
      ).map((u) => [u.id, u]),
    );

    const items: TimelineEntry[] = page.map((m) =>
      m.kind === 'POST'
        ? { kind: 'POST', at: m.at, post: postViews.get(m.post.id)! }
        : {
            kind: 'ACTIVITY',
            at: m.at,
            activity: m.activity,
            actorName: m.activity.actorId ? (names.get(m.activity.actorId)?.name ?? null) : null,
            files: activityFiles(m.activity, this.storage),
          },
    );
    return {
      items,
      nextCursor:
        merged.length > query.limit ? (page[page.length - 1]?.at.toISOString() ?? null) : null,
    };
  }
}

/** What the to-dos module may do to a project, through the public contract. */
export class ProjectContractUseCases {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectRepositoryPort,
    private readonly activities: ActivityRepositoryPort,
    private readonly directory?: UserDirectoryPort,
    private readonly storage?: StoragePort,
    private readonly reachedHandover?: (projectId: string) => Promise<unknown>,
  ) {}

  /**
   * One to-do's own history, oldest first, payment lines included. No access check: the to-dos
   * module has already decided the caller may see this to-do.
   */
  async todoActivity(projectId: string, todoId: string): Promise<TimelineEntry[]> {
    const rows = (await this.activities.list({ projectId, todoId, limit: 500 })).reverse();
    const ids = [...new Set(rows.flatMap((r) => (r.actorId ? [r.actorId] : [])))];
    const names = new Map(
      (this.directory && ids.length > 0 ? await this.directory.find(ids) : []).map((u) => [
        u.id,
        u.name,
      ]),
    );
    return rows.map((r) => ({
      kind: 'ACTIVITY' as const,
      at: r.at,
      activity: r,
      actorName: r.actorId ? (names.get(r.actorId) ?? null) : null,
      files: activityFiles(r, this.storage),
    }));
  }

  /** Admin or member only: the customer has no to-dos (they are team-only). NOT FOUND for everyone else. */
  async getMembership(actor: ActorRef, projectId: string) {
    const { project, viewer } = await this.access.loadAsMember(projectId, actor);
    if (viewer.isCustomer) throw AppError.notFound('Project not found.');
    return {
      id: project.id,
      name: project.name,
      memberIds: project.memberIds,
      pendingMemberIds: project.pendingMemberIds,
      stage: project.stage,
    };
  }

  async recordActivity(
    projectId: string,
    activity: Omit<NewProjectActivity, 'projectId' | 'at'> & { at?: Date },
  ) {
    await this.activities.add({
      projectId,
      at: activity.at ?? new Date(),
      type: activity.type,
      actorId: activity.actorId,
      data: activity.data,
      ...(activity.hidden ? { hidden: true } : {}),
    });
  }

  async getProjectAccess(actor: ActorRef, projectId: string) {
    const { project, viewer } = await this.access.loadAsMember(projectId, actor);
    return {
      id: project.id,
      name: project.name,
      memberIds: project.memberIds,
      customerId: project.customerId,
      role: viewer.isAdmin
        ? ('ADMIN' as const)
        : viewer.isCustomer
          ? ('CUSTOMER' as const)
          : ('MEMBER' as const),
      stage: project.stage,
    };
  }

  async basics(projectId: string) {
    const p = await this.projects.findById(projectId);
    return p
      ? {
          id: p.id,
          name: p.name,
          memberIds: p.memberIds,
          customerId: p.customerId,
          leadId: p.leadId,
          stage: p.stage,
          designStage: p.designStage,
          projectTypeId: p.projectTypeId,
          designerId: p.designerId,
          siteAddress: p.siteAddress,
          leadIds: p.leadIds,
          pendingMemberIds: p.pendingMemberIds,
          value: p.value,
        }
      : null;
  }

  /** Accounts / Admin correct the order value from the payment panel. */
  async setValue(projectId: string, value: number): Promise<void> {
    await this.projects.update(projectId, { value });
  }

  /** Payment cleared by operations: Dispatch and Installation members may now see the project. */
  async markPaymentCleared(projectId: string): Promise<void> {
    const p = await this.projects.findById(projectId);
    if (!p || p.paymentClearedAt) return;
    // The people waiting for clearance join now.
    await this.projects.update(projectId, {
      paymentClearedAt: new Date(),
      memberIds: [...new Set([...p.memberIds, ...p.pendingMemberIds])],
      pendingMemberIds: [],
    });
  }

  /** Operations moves the project along: PRODUCTION when it starts, SITE once dispatched. */
  async setStageFromOps(projectId: string, stage: 'PRODUCTION' | 'SITE'): Promise<void> {
    const p = await this.projects.findById(projectId);
    if (!p || p.stage === 'CLOSED') return;
    await this.projects.update(projectId, { stage, closedAt: null });
  }

  /** Operations keeps the project's status in step with its current stage (and whether it is late). */
  async setStep(projectId: string, step: ProjectStep, late: boolean): Promise<void> {
    const p = await this.projects.findById(projectId);
    if (!p || p.stage === 'CLOSED' || (p.step === step && p.stepLate === late)) return;
    await this.projects.update(projectId, { step, stepLate: late });
    if (step === 'HANDOVER' && p.step !== step) await this.reachedHandover?.(projectId);
  }

  async names(projectIds: string[]): Promise<Array<{ id: string; name: string }>> {
    if (projectIds.length === 0) return [];
    return (await this.projects.findByIds(projectIds)).map((p) => ({ id: p.id, name: p.name }));
  }

  /** Of these projects, the ones `actor` may use as staff (Admin: all; otherwise a member). With their names. */
  async filterAccessible(
    actor: ActorRef,
    projectIds: string[],
  ): Promise<Array<{ id: string; name: string }>> {
    if (projectIds.length === 0) return [];
    const found = await this.projects.findByIds(projectIds);
    const out: Array<{ id: string; name: string }> = [];
    const salesLeads = await this.access.salesLeads(actor, found);
    for (const p of found) {
      const v = viewerOf(p, actor, salesLeads);
      if (v.isAdmin || v.seesAll || v.isMember) out.push({ id: p.id, name: p.name });
    }
    return out;
  }
}
