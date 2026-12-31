import { z } from 'zod';
import { paginatedSchema } from './pagination.js';

export const NOTIFICATION_TYPES = [
  'PROPOSAL_SEEN',
  'PROPOSAL_SENT',
  'PROPOSAL_UNSEEN',
  'PROPOSAL_NO_ACTION',
  'LEAD_STAGNANT',
  'LEAD_FOLLOW_UP',
  'LEAD_REASSIGNMENT_NEEDED',
  'LEAD_TEAM_ADDED',
  'LEAD_ASSIGNED',
  'LEAD_CREATED',
  'LEAD_WON',
  'FILE_ADDED',
  'FILE_SHARED',
  'COMPLAINT_RAISED',
  'COMPLAINT_ASSIGNED',
  'COMPLAINT_RESOLVED',
  'COMPLAINT_REOPENED',
  'COMPLAINT_CLOSED',
  'COMPLAINT_COMMENT',
  'COMPLAINT_OVERDUE',
  'TODO_ASSIGNED',
  'TODO_DUE_CHANGED',
  'TODO_COMPLETED',
  'TODO_COMMENT',
  'TODO_OVERDUE',
  'PROJECT_CREATED',
  'PROJECT_ASSIGNED',
  'PROJECT_POST',
  'PROJECT_COMMENT',
  'PROJECT_APPROVED',
  'PROJECT_CLOSED',
  'OPS_STARTED',
  'OPS_STAGE_READY',
  'OPS_FORECAST_CHANGED',
  'OPS_OVERDUE',
  'OPS_READY_FOR_PAYMENT',
  'OPS_PAYMENT_CLEARED',
  'OPS_PAYMENT_RECEIVED',
  'OPS_REQUIREMENT',
  'DELIVERY_EARLY',
  'EMPLOYEE_ROLE_CHANGED',
  'EMPLOYEE_DEPARTMENT_CHANGED',
  'ACCOUNT_DELETION_REQUESTED',
] as const;
export const notificationTypeSchema = z.enum(NOTIFICATION_TYPES);
export type NotificationType = z.infer<typeof notificationTypeSchema>;

/** What a notification points at, so the app can open the right screen. */
export const NOTIFICATION_REF_KINDS = [
  'LEAD',
  'PROPOSAL',
  'PROJECT',
  'TODO',
  'COMPLAINT',
  /** A project's operations page (production → handover); `id` is the project id. */
  'OPS',
] as const;
export const notificationRefSchema = z.object({
  kind: z.enum(NOTIFICATION_REF_KINDS),
  id: z.string(),
  /** For a project: the post to open (and scroll to), when there is one. */
  postId: z.string().optional(),
  /** For a to-do: the project it belongs to, so the app can open it in context. */
  projectId: z.string().optional(),
  /** For a document: the file to open. */
  fileId: z.string().optional(),
});
export type NotificationRefDto = z.infer<typeof notificationRefSchema>;

export const notificationSchema = z.object({
  id: z.string(),
  type: notificationTypeSchema,
  title: z.string(),
  body: z.string(),
  ref: notificationRefSchema.nullable(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type NotificationDto = z.infer<typeof notificationSchema>;

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  /** `true` returns only unread notifications. */
  unread: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type ListNotificationsQueryDto = z.infer<typeof listNotificationsQuerySchema>;
export const notificationPageSchema = paginatedSchema(notificationSchema);

export const notificationIdParamsSchema = z.object({ id: z.string().min(1) });

export const unreadCountSchema = z.object({ count: z.number().int() });
export type UnreadCountDto = z.infer<typeof unreadCountSchema>;

export const readAllResultSchema = z.object({ marked: z.number().int() });

/** How many alerts a reminder run created, per rule. */
export const reminderRunResultSchema = z.object({
  unseen: z.number().int(),
  noAction: z.number().int(),
  stagnant: z.number().int(),
  /** To-dos past their due date that were not yet reminded. */
  todoOverdue: z.number().int(),
  /** Complaints still unresolved after the allowed days. */
  complaintOverdue: z.number().int(),
  /** Operations stages past their forecast date and not done. */
  opsOverdue: z.number().int(),
  /** Leads whose follow-up day has come (told from 9 am). */
  followUpDue: z.number().int().default(0),
});
export type ReminderRunResultDto = z.infer<typeof reminderRunResultSchema>;
