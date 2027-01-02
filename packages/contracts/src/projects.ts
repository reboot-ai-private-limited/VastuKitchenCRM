import { salesBriefSchema } from './leads.js';
import { z } from 'zod';
import { leadActivitySchema } from './leads.js';
import { roleSchema, type RoleName } from './auth.js';
import { staffRoleSchema } from './identity.js';
import { OPS_STAGES, OPS_STAGE_LABEL } from './operations.js';
import {
  MAX_IMAGES_PER_COMMENT,
  MAX_IMAGES_PER_POST,
  imageInputSchema,
  imageSchema,
} from './uploads.js';

/* ── vocabularies ─────────────────────────────────────────────────────────── */

export const PROJECT_STAGES = ['DESIGN', 'PRODUCTION', 'SITE', 'CLOSED'] as const;
export const projectStageSchema = z.enum(PROJECT_STAGES);
export type ProjectStage = z.infer<typeof projectStageSchema>;

export const DESIGN_STAGES = [
  'NOT_STARTED',
  'IN_DESIGN',
  'SHARED',
  'APPROVED',
  /** Set only by marking the "Design approved" to-do "Not needed". */
  'NOT_NEEDED',
] as const;
/** The stages a person may choose. */
export const PICKABLE_DESIGN_STAGES = ['NOT_STARTED', 'IN_DESIGN', 'SHARED', 'APPROVED'] as const;
/** Nothing is waiting on design any more: production, payments and extras may go ahead. */
export const designSettled = (stage: string): boolean =>
  stage === 'APPROVED' || stage === 'NOT_NEEDED';
export const designStageSchema = z.enum(DESIGN_STAGES);
export type DesignStage = z.infer<typeof designStageSchema>;

/** Who sees a post: `CLIENT` = the team and the customer; `TEAM` = staff on the project only. */
export const POST_VISIBILITIES = ['CLIENT', 'TEAM'] as const;
export const postVisibilitySchema = z.enum(POST_VISIBILITIES);
export type PostVisibility = z.infer<typeof postVisibilitySchema>;

export const POST_KINDS = ['UPDATE', 'FINAL_DELIVERY'] as const;
export const postKindSchema = z.enum(POST_KINDS);
export type PostKind = z.infer<typeof postKindSchema>;

const person = z.object({ id: z.string(), name: z.string() });

/* ── project status (the one step a project is at) ───────────────────────── */

/**
 * Where a project is, start to finish: designing, then each production step, then handed over.
 * Set automatically (by design work and operations), never picked by hand.
 */
export const PROJECT_STEPS = ['DESIGN', ...OPS_STAGES, 'HANDED_OVER'] as const;
export const projectStepSchema = z.enum(PROJECT_STEPS);
export type ProjectStep = z.infer<typeof projectStepSchema>;

export const PROJECT_STEP_LABEL: Record<ProjectStep, string> = {
  DESIGN: 'Design',
  ...OPS_STAGE_LABEL,
  HANDED_OVER: 'Handed over',
};

/** One line per step, shown as a tooltip on the status. */
export const PROJECT_STEP_HELP: Record<ProjectStep, string> = {
  DESIGN: 'Designing with the customer, until they approve the design',
  FINAL_ESTIMATE: 'Estimation prepares the final BOQ / costing from the approved design',
  PRODUCTION_LISTS: 'Production prepares the cut list, hardware BOQ, appliances and stone lists',
  MATERIAL: 'Purchase buys and receives the material on the lists',
  FACTORY: 'Factory: pasting, cutting, edge binding, boring and packing',
  PAYMENT: 'Packed: waiting for Accounts to clear the job for dispatch',
  DISPATCH: 'Cleared: waiting to be loaded and sent to site',
  INSTALLATION: 'Fitting on site',
  HANDOVER: 'Installed: handing over to the customer',
  HANDED_OVER: 'Handed over to the customer. Done',
};

/* ── project teams ────────────────────────────────────────────────────────── */

/**
 * Roles that join a project only once its payment is cleared: they must never learn whether a
 * customer has paid, so until then the project does not exist for them.
 */
export const AFTER_CLEARANCE_ROLES: readonly RoleName[] = ['DISPATCH', 'INSTALLATION'];

/**
 * Department heads (`isLead`) of these roles oversee every project past design, so they can staff
 * it and follow it without being added one project at a time.
 */
export const OVERSEEING_HEAD_ROLES: readonly RoleName[] = [
  'ESTIMATION',
  'OFFICE',
  'PRODUCTION',
  'FACTORY',
  'ACCOUNTS',
  'DISPATCH',
  'INSTALLATION',
];

export const projectMemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  designation: z.string().nullable(),
  /** Their department. */
  role: roleSchema,
  /** The team lead for their department on this project: gets the alerts, shown as owner. */
  teamLead: z.boolean(),
  /** Assigned, but joins only once payment is cleared (Dispatch, Installation). */
  waiting: z.boolean(),
});
export type ProjectMemberDto = z.infer<typeof projectMemberSchema>;

export const teamParamsSchema = z.object({ id: z.string().min(1), dept: staffRoleSchema });

/** Replaces ONE department's people on a project. `leadId` must be one of them (default: the first). */
export const setTeamBodySchema = z.object({
  userIds: z.array(z.string().min(1)).max(30),
  leadId: z.string().min(1).nullable().optional(),
});
export type SetTeamBodyDto = z.infer<typeof setTeamBodySchema>;

export const teamCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  designation: z.string().nullable(),
});
export type TeamCandidateDto = z.infer<typeof teamCandidateSchema>;

/* ── projects ─────────────────────────────────────────────────────────────── */

const orderNumberSchema = z.string().trim().min(1).max(64);

export const projectSchema = z.object({
  orderNumber: orderNumberSchema.nullish(),
  id: z.string(),
  name: z.string(),
  customer: z.object({ id: z.string(), name: z.string(), phone: z.string() }),
  /** The lead this project came from, if any (a repeat customer's new project has none). */
  leadId: z.string().nullable(),
  salesBrief: salesBriefSchema.optional(),
  siteAddress: z.string().nullable(),
  /** Rupees. Null for roles that never see money. */
  value: z.number().int().nullable(),
  stage: projectStageSchema,
  /** The one step the project is at (the status everyone sees). */
  step: projectStepSchema,
  /** That step is past its planned date. */
  stepLate: z.boolean(),
  designStage: designStageSchema,
  /** Which master to-do list it was given (a kitchen, a wardrobe …). Null: the original one. */
  projectTypeId: z.string().nullish(),
  designer: person.nullable(),
  /** Staff on the project (includes the designer), with their department and team-lead flag. */
  members: z.array(projectMemberSchema),
  /**
   * What the CALLER is on this project: ADMIN (sees all), MEMBER (on the team, or a department
   * head overseeing it), CUSTOMER, or SUMMARY (e.g. the salesperson who owns the lead).
   */
  assignedSales: z.boolean().optional(),
  myAccess: z.enum(['ADMIN', 'MEMBER', 'CUSTOMER', 'SUMMARY']),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
});
export type ProjectDto = z.infer<typeof projectSchema>;

export const projectIdParamsSchema = z.object({ id: z.string().min(1) });

/** Pick an existing customer, or a lead (its customer is found or created). Exactly one. */
export const createProjectBodySchema = z
  .object({
    orderNumber: orderNumberSchema.optional(),
    customerId: z.string().min(1).optional(),
    leadId: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(160),
    siteAddress: z.string().trim().min(1).max(500).optional(),
    value: z.number().int().min(0).max(10_000_000_000).optional(),
    /** Which kind of project: decides its to-dos. Left out: the original (Kitchen). */
    projectTypeId: z.string().min(1).max(40).optional(),
  })
  .refine((v) => (v.customerId === undefined) !== (v.leadId === undefined), {
    message: 'Give either customerId or leadId, not both',
    path: ['customerId'],
  });
export type CreateProjectBodyDto = z.infer<typeof createProjectBodySchema>;

export const updateProjectBodySchema = z
  .object({
    orderNumber: orderNumberSchema.nullish(),
    name: z.string().trim().min(1).max(160),
    siteAddress: z.string().trim().min(1).max(500).nullable(),
    value: z.number().int().min(0).max(10_000_000_000).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateProjectBodyDto = z.infer<typeof updateProjectBodySchema>;

/** Replaces the member list. The designer, if given, is added to the members automatically. */
export const setMembersBodySchema = z.object({
  memberIds: z.array(z.string().min(1)).max(50),
  designerId: z.string().min(1).nullable(),
});
export type SetMembersBodyDto = z.infer<typeof setMembersBodySchema>;

export const changeStageBodySchema = z.object({ stage: z.enum(['DESIGN', 'PRODUCTION', 'SITE']) });
export const changeDesignStageBodySchema = z.object({
  designStage: z.enum(PICKABLE_DESIGN_STAGES),
});

export const listProjectsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().min(1).optional(),
  stage: projectStageSchema.optional(),
  step: projectStepSchema.optional(),
  late: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  designStage: designStageSchema.optional(),
  designerId: z.string().min(1).optional(),
  customerId: z.string().min(1).optional(),
  /** Everyone who can access the lead may list its projects (a summary, never the feeds). */
  leadId: z.string().min(1).optional(),
});
export type ListProjectsQueryDto = z.infer<typeof listProjectsQuerySchema>;

/* ── feed ─────────────────────────────────────────────────────────────────── */

export const commentSchema = z.object({
  id: z.string(),
  postId: z.string(),
  author: person.extend({ isCustomer: z.boolean() }),
  text: z.string().nullable(),
  images: z.array(imageSchema),
  createdAt: z.string(),
  /** The author or an Admin. */
  canDelete: z.boolean(),
});
export type CommentDto = z.infer<typeof commentSchema>;

export const postSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  author: person.extend({ designation: z.string().nullable(), isCustomer: z.boolean() }),
  visibility: postVisibilitySchema,
  kind: postKindSchema,
  text: z.string().nullable(),
  images: z.array(imageSchema),
  commentCount: z.number().int(),
  /** The latest few comments (oldest first); open the post for the whole thread. */
  recentComments: z.array(commentSchema),
  /** Set once the customer has approved the post's design. */
  approval: z.object({ by: person, at: z.string() }).nullable(),
  /** What the current viewer may do, so apps never guess. */
  canDelete: z.boolean(),
  canApprove: z.boolean(),
  createdAt: z.string(),
});
export type PostDto = z.infer<typeof postSchema>;

export const createPostBodySchema = z
  .object({
    text: z.string().trim().min(1).max(5000).optional(),
    images: z.array(imageInputSchema).max(MAX_IMAGES_PER_POST).default([]),
    /** Defaults to TEAM, so nothing reaches the customer by accident. A customer's posts are always CLIENT. */
    visibility: postVisibilitySchema.default('TEAM'),
    /** FINAL_DELIVERY needs at least one photo and is always visible to the customer. */
    kind: postKindSchema.default('UPDATE'),
  })
  .refine((v) => v.text !== undefined || v.images.length > 0, {
    message: 'Write something or add a photo',
    path: ['text'],
  })
  .refine((v) => v.kind !== 'FINAL_DELIVERY' || v.images.length > 0, {
    message: 'A final delivery post needs at least one photo',
    path: ['images'],
  });
export type CreatePostBodyDto = z.infer<typeof createPostBodySchema>;

export const listPostsQuerySchema = z.object({
  /** Only one tab. Omit for everything the viewer may see. */
  visibility: postVisibilitySchema.optional(),
  /** `nextCursor` from the previous page. */
  before: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ListPostsQueryDto = z.infer<typeof listPostsQuerySchema>;

export const postPageSchema = z.object({
  items: z.array(postSchema),
  /** Pass as `before` to load older posts; null when there are no more. */
  nextCursor: z.string().nullable(),
});
export type PostPageDto = z.infer<typeof postPageSchema>;

export const postIdParamsSchema = z.object({
  id: z.string().min(1),
  postId: z.string().min(1),
});
export const commentIdParamsSchema = postIdParamsSchema.extend({ commentId: z.string().min(1) });

/** Text, photos, or both — a reply is often just a photo. */
export const createCommentBodySchema = z
  .object({
    text: z.string().trim().min(1).max(2000).optional(),
    images: z.array(imageInputSchema).max(MAX_IMAGES_PER_COMMENT).optional(),
  })
  .refine((v) => v.text !== undefined || (v.images?.length ?? 0) > 0, {
    message: 'Write something or add a photo',
    path: ['text'],
  });
export type CreateCommentBodyDto = z.infer<typeof createCommentBodySchema>;

/** The lead's story so far, oldest first — shown collapsed on the project (Admin and the lead's owner). */
export const journeySchema = z.array(leadActivitySchema);

/* ── project timeline (posts + team activity, one stream) ─────────────────── */

/** Compact "change log" lines the team sees in the feed. Never shown to the customer. */
export const PROJECT_ACTIVITY_TYPES = [
  'TODO_CREATED',
  'TODO_ASSIGNED',
  'TODO_DUE_CHANGED',
  'TODO_COMPLETED',
  'TODO_REOPENED',
  'TODO_OPENED',
  'TODO_OVERRIDDEN',
  'TODO_SKIPPED',
  /** A step of a to-do changed (`data.status`). */
  'TODO_STATUS',
  /** Files or photos added to a to-do: `data.files` lists them, `files` on the DTO previews them. */
  'TODO_FILES_ADDED',
  'TODO_MEASUREMENT',
  'GATE_PASS',
  /** Goods went to the site before the project reached Dispatch (`data.number`, `data.reason`). */
  'EARLY_DELIVERY',
  /** Accounts let a payment to-do through with money still due (`data.reason`). */
  'TODO_CLEARED',
  'FILE_ADDED',
  'FILE_SHARED',
  'FILES_SAVED',
  'COMPLAINT_RAISED',
  'COMPLAINT_ASSIGNED',
  'COMPLAINT_RESOLVED',
  'COMPLAINT_REOPENED',
  'COMPLAINT_CLOSED',
  'OPS_STARTED',
  'OPS_STAGE_DONE',
  'OPS_FORECAST_CHANGED',
  'OPS_ITEM_DONE',
  'OPS_REQUIREMENT_RAISED',
  'OPS_REQUIREMENT_RESOLVED',
  /** The Google review link went to the customer (`data.via`). */
  'REVIEW_LINK_SHARED',
  'REVIEW_DONE',
  /** The Admin allowed handover without a review (`data.reason`). */
  'REVIEW_WAIVED',
  'HANDED_OVER',
] as const;
export const projectActivityTypeSchema = z.enum(PROJECT_ACTIVITY_TYPES);
export type ProjectActivityType = z.infer<typeof projectActivityTypeSchema>;

export const projectActivitySchema = z.object({
  id: z.string(),
  type: projectActivityTypeSchema,
  at: z.string(),
  actor: person.nullable(),
  /** Type-specific, e.g. `{ todoId, todoTitle }`. */
  data: z.record(z.unknown()),
  /** TODO_FILES_ADDED only: the files, with short-lived links to show or open them. */
  files: z
    .array(
      z.object({
        fileName: z.string(),
        image: z.boolean(),
        url: z.string(),
        thumbUrl: z.string().nullable(),
      }),
    )
    .optional(),
});
export type ProjectActivityDto = z.infer<typeof projectActivitySchema>;

export const timelineItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('POST'), at: z.string(), post: postSchema }),
  z.object({ kind: z.literal('ACTIVITY'), at: z.string(), activity: projectActivitySchema }),
]);
export type TimelineItemDto = z.infer<typeof timelineItemSchema>;

export const listTimelineQuerySchema = z.object({
  /** `nextCursor` from the previous page. */
  before: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ListTimelineQueryDto = z.infer<typeof listTimelineQuerySchema>;

export const timelinePageSchema = z.object({
  items: z.array(timelineItemSchema),
  nextCursor: z.string().nullable(),
});
export type TimelinePageDto = z.infer<typeof timelinePageSchema>;

/* ── Google review before handover ────────────────────────────────────────── */

export const REVIEW_SHARE_CHANNELS = ['WHATSAPP', 'MESSAGE', 'LINK'] as const;
export const reviewShareChannelSchema = z.enum(REVIEW_SHARE_CHANNELS);
export type ReviewShareChannel = z.infer<typeof reviewShareChannelSchema>;

export const handoverReviewSchema = z.object({
  customer: z.object({ name: z.string(), phone: z.string() }),
  /** The Google review link from Settings; null until the Admin adds it. */
  link: z.string().nullable(),
  /** The ready-to-send message (template filled in). Null without a link. */
  message: z.string().nullable(),
  shared: z.object({ at: z.string(), by: person, via: reviewShareChannelSchema }).nullable(),
  done: z.object({ at: z.string(), by: person, proofUrl: z.string().nullable() }).nullable(),
  /** The Admin let this one through without a review. */
  waived: z.object({ at: z.string(), by: person, reason: z.string() }).nullable(),
  /** The customer's sales person or the Admin: may share, confirm and hand over. */
  canAct: z.boolean(),
  canWaive: z.boolean(),
});
export type HandoverReviewDto = z.infer<typeof handoverReviewSchema>;

export const shareReviewBodySchema = z.object({ via: reviewShareChannelSchema });
export type ShareReviewBodyDto = z.infer<typeof shareReviewBodySchema>;
export const reviewDoneBodySchema = z.object({
  /** A screenshot of the review, uploaded through this project's upload ticket. */
  proof: imageInputSchema.optional(),
});
export type ReviewDoneBodyDto = z.infer<typeof reviewDoneBodySchema>;
export const waiveReviewBodySchema = z.object({ reason: z.string().trim().min(3).max(500) });
export type WaiveReviewBodyDto = z.infer<typeof waiveReviewBodySchema>;
