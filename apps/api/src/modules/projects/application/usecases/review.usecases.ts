import type { HandoverReviewDto, ReviewDoneBodyDto, ReviewShareChannel } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { isInFolder, projectFolder } from '@/shared/storage/folders.js';
import type {
  ActivityRepositoryPort,
  ActorRef,
  LeadsGatewayPort,
  ProjectRepositoryPort,
  ProjectSettingsPort,
  UserDirectoryPort,
} from '../../domain/ports.js';
import type { HandoverReview, Project } from '../../domain/project.entity.js';
import type { ProjectAccess } from '../services/projectAccess.js';

const EMPTY: HandoverReview = {
  sharedAt: null,
  sharedById: null,
  sharedVia: null,
  doneAt: null,
  doneById: null,
  proofPublicId: null,
  waivedAt: null,
  waivedById: null,
  waivedReason: null,
};

/** Who may hand a project over, and whether the review allows it. */
export class HandoverRules {
  constructor(
    private readonly leads: LeadsGatewayPort,
    private readonly directory: UserDirectoryPort,
  ) {}

  /** The lead's sales person; without one, the Sales people on the project. */
  async salesIds(project: Project): Promise<string[]> {
    const owner = project.leadId ? await this.leads.ownerOf(project.leadId) : null;
    if (owner) {
      const [user] = await this.directory.find([owner]);
      if (user?.active && user.role !== 'CUSTOMER') return [owner];
    }
    return (await this.directory.find(project.memberIds))
      .filter((u) => u.active && u.role === 'SALES')
      .map((u) => u.id);
  }

  async mayHandOver(actor: ActorRef, project: Project): Promise<boolean> {
    return actor.role === 'ADMIN' || (await this.salesIds(project)).includes(actor.id);
  }

  async assertMayClose(actor: ActorRef, project: Project): Promise<void> {
    if (!(await this.mayHandOver(actor, project)))
      throw AppError.forbidden("Only the customer's sales person or the Admin can hand over.");
    if (!project.review?.doneAt && !project.review?.waivedAt)
      throw AppError.conflict(
        'Share the Google review link and mark "Review done" before handover.',
      );
  }
}

export function reviewMessage(template: string, values: Record<string, string>): string {
  const text = template.replace(/\{(customer|company|project|link)\}/g, (_, k) => values[k] ?? '');
  // A template that forgot the link would ask for a review with no way to leave one.
  return template.includes('{link}') ? text : `${text}\n${values['link']}`;
}

export class HandoverReviewUseCases {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectRepositoryPort,
    private readonly activities: ActivityRepositoryPort,
    private readonly directory: UserDirectoryPort,
    private readonly settings: ProjectSettingsPort,
    private readonly storage: StoragePort,
    private readonly rules: HandoverRules,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async get(actor: ActorRef, projectId: string): Promise<HandoverReviewDto> {
    const { project, viewer } = await this.access.loadForSummary(projectId, actor);
    if (viewer.isCustomer) throw AppError.notFound('Project not found.');
    return this.view(actor, project);
  }

  async shared(
    actor: ActorRef,
    projectId: string,
    via: ReviewShareChannel,
  ): Promise<HandoverReviewDto> {
    const project = await this.load(actor, projectId);
    const review = { ...EMPTY, ...project.review };
    const updated = await this.save(project, {
      ...review,
      sharedAt: this.now(),
      sharedById: actor.id,
      sharedVia: via,
    });
    // Copying twice is one share; a different way of sending it is worth a line.
    if (review.sharedVia !== via) await this.log(projectId, actor, 'REVIEW_LINK_SHARED', { via });
    return this.view(actor, updated);
  }

  async done(
    actor: ActorRef,
    projectId: string,
    input: ReviewDoneBodyDto,
  ): Promise<HandoverReviewDto> {
    const project = await this.load(actor, projectId);
    if (project.review?.doneAt) return this.view(actor, project);
    const proof = input.proof?.publicId ?? null;
    if (proof && !isInFolder(proof, projectFolder(this.storage.rootFolder, project.id)))
      throw AppError.badRequest('That screenshot does not belong to this project.', [
        { path: ['proof'], message: 'Upload it through this project' },
      ]);
    const updated = await this.save(project, {
      ...EMPTY,
      ...project.review,
      doneAt: this.now(),
      doneById: actor.id,
      proofPublicId: proof,
    });
    await this.log(projectId, actor, 'REVIEW_DONE', {});
    return this.view(actor, updated);
  }

  /** The customer will not review: the Admin lets the handover go ahead, with the reason. */
  async waive(actor: ActorRef, projectId: string, reason: string): Promise<HandoverReviewDto> {
    if (actor.role !== 'ADMIN') throw AppError.forbidden();
    const project = await this.load(actor, projectId);
    const updated = await this.save(project, {
      ...EMPTY,
      ...project.review,
      waivedAt: this.now(),
      waivedById: actor.id,
      waivedReason: reason,
    });
    await this.log(projectId, actor, 'REVIEW_WAIVED', { reason });
    return this.view(actor, updated);
  }

  private async load(actor: ActorRef, projectId: string): Promise<Project> {
    const { project } = await this.access.loadForSummary(projectId, actor);
    if (!(await this.rules.mayHandOver(actor, project)))
      throw AppError.forbidden("Only the customer's sales person or the Admin can do this.");
    if (project.stage === 'CLOSED') throw AppError.conflict('This project is already closed.');
    return project;
  }

  private async save(project: Project, review: HandoverReview): Promise<Project> {
    const updated = await this.projects.update(project.id, { review });
    if (!updated) throw AppError.notFound('Project not found.');
    return updated;
  }

  private log(
    projectId: string,
    actor: ActorRef,
    type: 'REVIEW_LINK_SHARED' | 'REVIEW_DONE' | 'REVIEW_WAIVED',
    data: Record<string, unknown>,
  ) {
    return this.activities.add({ projectId, type, actorId: actor.id, at: this.now(), data });
  }

  private async view(actor: ActorRef, project: Project): Promise<HandoverReviewDto> {
    const review = project.review ?? EMPTY;
    const ids = [project.customerId, review.sharedById, review.doneById, review.waivedById].filter(
      (id): id is string => !!id,
    );
    const users = new Map((await this.directory.find(ids)).map((u) => [u.id, u]));
    const person = (id: string | null) => ({
      id: id ?? '',
      name: (id && users.get(id)?.name) || 'Someone',
    });
    const customer = users.get(project.customerId);
    const { link, template, company } = await this.settings.reviewRequest();
    const open = project.stage !== 'CLOSED';
    return {
      customer: { name: customer?.name ?? 'Customer', phone: customer?.phone ?? '' },
      link: link || null,
      message: link
        ? reviewMessage(template, {
            customer: customer?.name ?? 'there',
            company,
            project: project.name,
            link,
          })
        : null,
      shared:
        review.sharedAt && review.sharedVia
          ? {
              at: new Date(review.sharedAt).toISOString(),
              by: person(review.sharedById),
              via: review.sharedVia,
            }
          : null,
      done: review.doneAt
        ? {
            at: new Date(review.doneAt).toISOString(),
            by: person(review.doneById),
            proofUrl: review.proofPublicId
              ? this.storage.imageUrls(review.proofPublicId).url
              : null,
          }
        : null,
      waived: review.waivedAt
        ? {
            at: new Date(review.waivedAt).toISOString(),
            by: person(review.waivedById),
            reason: review.waivedReason ?? '',
          }
        : null,
      canAct: open && (await this.rules.mayHandOver(actor, project)),
      canWaive: open && actor.role === 'ADMIN',
    };
  }
}

/**
 * The sales person is on their customer's project from the start: they need its to-dos, chat and
 * alerts, and they hand it over at the end.
 */
export class SalesOwnerJoins {
  constructor(
    private readonly projects: ProjectRepositoryPort,
    private readonly rules: HandoverRules,
  ) {}

  /** The sales person now on the project; null when there is nobody. */
  async join(projectId: string): Promise<string | null> {
    const project = await this.projects.findById(projectId);
    if (!project || project.stage === 'CLOSED') return null;
    const [first] = await this.rules.salesIds(project);
    if (!first) return null;
    if (!project.memberIds.includes(first))
      await this.projects.update(projectId, { memberIds: [...project.memberIds, first] });
    return first;
  }

  /**
   * The lead changed hands: the new owner joins every open project of it. Returns those at
   * handover, where there is something for them to do at once.
   */
  async leadReassigned(leadId: string): Promise<Array<{ projectId: string; ownerId: string }>> {
    const all = await this.projects.list({ leadId, page: 1, pageSize: 50 });
    const due = await this.projects.list({ leadId, step: 'HANDOVER', page: 1, pageSize: 50 });
    const atHandover = new Set(due.items.map((p) => p.id));
    const joined: Array<{ projectId: string; ownerId: string }> = [];
    for (const project of all.items) {
      const ownerId = await this.join(project.id);
      if (ownerId && atHandover.has(project.id)) joined.push({ projectId: project.id, ownerId });
    }
    return joined;
  }
}
