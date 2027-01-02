import { can, hidesMoney } from '@/shared/access/permissions.js';
import { viewerOf } from '../application/services/projectAccess.js';
import type { ActorRef } from '../domain/ports.js';
import type { Project } from '../domain/project.entity.js';

function accessOf(p: Project, actor?: ActorRef): ProjectDto['myAccess'] {
  if (!actor) return 'SUMMARY';
  const v = viewerOf(p, actor);
  return v.isAdmin
    ? 'ADMIN'
    : v.isCustomer
      ? 'CUSTOMER'
      : v.isMember || v.seesAll
        ? 'MEMBER'
        : 'SUMMARY';
}
import type {
  CommentDto,
  LeadActivityDto,
  PostDto,
  ProjectDto,
  TimelineItemDto,
} from '@vastu/contracts';
import type { CommentView, PostView } from '../application/services/feedViews.js';
import type { TimelineEntry } from '../application/usecases/timeline.usecases.js';
import type { ProjectView } from '../application/services/projectViews.js';
import type { JourneyEntry } from '../domain/ports.js';

/** Roles without the Money permission get no `value`. The customer sees their own project's value. */
export const toProjectDto = (
  { project: p, customer, designer, members, assignedSales }: ProjectView,
  viewer?: ActorRef,
): ProjectDto => ({
  id: p.id,
  name: p.name,
  orderNumber: p.orderNumber ?? null,
  customer,
  leadId: p.leadId,
  ...(p.salesBrief &&
    viewer &&
    viewer.role !== 'CUSTOMER' &&
    (assignedSales || ['ADMIN', 'MEMBER'].includes(accessOf(p, viewer))) && {
      salesBrief: p.salesBrief,
    }),
  siteAddress: p.siteAddress,
  value: viewer && viewer.role !== 'CUSTOMER' && hidesMoney(viewer.role) ? null : p.value,
  stage: p.stage,
  step: p.step,
  stepLate: p.stepLate,
  designStage: p.designStage,
  projectTypeId: p.projectTypeId,
  designer,
  members,
  ...(assignedSales && viewer && can(viewer.role, 'projects', 'EDIT') && { assignedSales: true }),
  myAccess: assignedSales ? 'MEMBER' : accessOf(p, viewer),
  createdAt: p.createdAt.toISOString(),
  closedAt: p.closedAt ? p.closedAt.toISOString() : null,
});

export const toCommentDto = (v: CommentView): CommentDto => ({
  id: v.comment.id,
  postId: v.comment.postId,
  author: { id: v.comment.authorId, name: v.authorName, isCustomer: v.authorIsCustomer },
  text: v.comment.text,
  images: v.images,
  createdAt: v.comment.createdAt.toISOString(),
  canDelete: v.canDelete,
});

export const toPostDto = (v: PostView): PostDto => ({
  id: v.post.id,
  projectId: v.post.projectId,
  author: {
    id: v.post.authorId,
    name: v.authorName,
    designation: v.authorDesignation,
    isCustomer: v.authorIsCustomer,
  },
  visibility: v.post.visibility,
  kind: v.post.kind,
  text: v.post.text,
  images: v.images,
  commentCount: v.post.commentCount,
  recentComments: v.recentComments.map(toCommentDto),
  approval:
    v.post.approvedById && v.post.approvedAt
      ? {
          by: { id: v.post.approvedById, name: v.approvedByName ?? 'Customer' },
          at: v.post.approvedAt.toISOString(),
        }
      : null,
  canDelete: v.canDelete,
  canApprove: v.canApprove,
  createdAt: v.post.createdAt.toISOString(),
});

export const toJourneyDto = (e: JourneyEntry): LeadActivityDto => ({
  id: e.id,
  type: e.type as LeadActivityDto['type'],
  at: e.at.toISOString(),
  by: e.byUserId ? { id: e.byUserId, name: e.byName ?? 'Unknown' } : null,
  data: e.data,
});

export const toTimelineItemDto = (e: TimelineEntry): TimelineItemDto =>
  e.kind === 'POST'
    ? { kind: 'POST', at: e.at.toISOString(), post: toPostDto(e.post) }
    : {
        kind: 'ACTIVITY',
        at: e.at.toISOString(),
        activity: {
          id: e.activity.id,
          type: e.activity.type,
          at: e.at.toISOString(),
          actor: e.activity.actorId
            ? { id: e.activity.actorId, name: e.actorName ?? 'Unknown' }
            : null,
          data: e.activity.data,
          ...(e.files ? { files: e.files } : {}),
        },
      };
