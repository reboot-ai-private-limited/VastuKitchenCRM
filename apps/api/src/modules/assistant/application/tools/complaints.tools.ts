import { COMPLAINT_STATUSES, complaintStatusSchema } from '@vastu/contracts';
import { z } from 'zod';
import type { ComplaintsPublicContract } from '@/modules/complaints/complaints.public.js';
import type { ToolRegistry } from '../services/toolRegistry.js';

export function registerComplaintsTools(
  registry: ToolRegistry,
  deps: { complaints: ComplaintsPublicContract },
): void {
  registry.register({
    name: 'complaints_list',
    description: 'List authorized service complaints with optional status, projectId, or assignedTo ("me" or userId) filter.',
    section: 'complaints',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: [...COMPLAINT_STATUSES] },
        projectId: { type: 'string' },
        assignedTo: { type: 'string', description: 'User id or "me".' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        status: complaintStatusSchema.optional(),
        projectId: z.string().min(1).optional(),
        assignedTo: z.string().min(1).optional(),
        limit: z.number().int().min(1).max(100).default(25),
      })
      .strict(),
    execute: async (args, ctx) => {
      const res = await deps.complaints.listComplaints(ctx.actor, {
        page: 1,
        pageSize: args.limit,
        ...(args.status ? { status: args.status } : {}),
        ...(args.projectId ? { projectId: args.projectId } : {}),
        ...(args.assignedTo ? { assignedTo: args.assignedTo } : {}),
      });
      return {
        summary: `Listed ${res.items.length} complaint(s) (of ${res.total})`,
        data: res,
        verifiedRefs: res.items.map((c) => ({
          kind: 'COMPLAINT' as const,
          id: c.id,
          label: `${c.projectName} · ${c.status}`,
        })),
      };
    },
  });

  registry.register({
    name: 'complaints_get',
    description: 'Get full details, status history, and comments for an authorized complaint.',
    section: 'complaints',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        complaintId: { type: 'string' },
      },
      required: ['complaintId'],
      additionalProperties: false,
    },
    schema: z.object({ complaintId: z.string().min(1) }).strict(),
    execute: async (args, ctx) => {
      const c = await deps.complaints.getComplaint(ctx.actor, args.complaintId);
      return {
        summary: `Loaded complaint on "${c.projectName}" (${c.status})`,
        data: c,
        targetRef: { kind: 'COMPLAINT', id: c.id, label: `${c.projectName} · ${c.status}` },
      };
    },
  });

  registry.register({
    name: 'complaints_raise',
    description: 'Raise a new service complaint on a project.',
    section: 'complaints',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        description: { type: 'string' },
      },
      required: ['projectId', 'description'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        description: z.string().trim().min(1).max(2000),
      })
      .strict(),
    execute: async (args, ctx) => {
      const c = await deps.complaints.raiseComplaint(ctx.actor, args, {
        idempotencyKey: ctx.idempotencyKey,
      });
      return {
        summary: `Raised complaint on "${c.projectName}"`,
        data: c,
        targetRef: { kind: 'COMPLAINT', id: c.id, label: `${c.projectName} complaint` },
      };
    },
  });

  registry.register({
    name: 'complaints_assign',
    description: 'Assign an open or active complaint to a technician.',
    section: 'complaints',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        complaintId: { type: 'string' },
        assigneeId: { type: 'string' },
      },
      required: ['complaintId', 'assigneeId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        complaintId: z.string().min(1),
        assigneeId: z.string().min(1),
      })
      .strict(),
    execute: async (args, ctx) => {
      const c = await deps.complaints.assignComplaint(
        ctx.actor,
        args.complaintId,
        { assigneeId: args.assigneeId },
        { idempotencyKey: ctx.idempotencyKey },
      );
      return {
        summary: `Assigned complaint on "${c.projectName}" to ${c.assignedTo?.name ?? args.assigneeId}`,
        data: c,
        targetRef: { kind: 'COMPLAINT', id: c.id, label: c.projectName },
      };
    },
  });

  registry.register({
    name: 'complaints_resolve',
    description:
      'Mark an assigned complaint RESOLVED with a resolution note (and optional already-uploaded photo publicIds).',
    section: 'complaints',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        complaintId: { type: 'string' },
        note: { type: 'string' },
        imagePublicIds: { type: 'array', items: { type: 'string' } },
      },
      required: ['complaintId', 'note'],
      additionalProperties: false,
    },
    schema: z
      .object({
        complaintId: z.string().min(1),
        note: z.string().trim().min(1).max(2000),
        imagePublicIds: z.array(z.string().min(1).max(300)).max(5).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const c = await deps.complaints.resolveComplaint(
        ctx.actor,
        args.complaintId,
        {
          note: args.note,
          ...(args.imagePublicIds
            ? { images: args.imagePublicIds.map((publicId) => ({ publicId })) }
            : {}),
        },
        { idempotencyKey: ctx.idempotencyKey },
      );
      return {
        summary: `Resolved complaint on "${c.projectName}"`,
        data: c,
        targetRef: { kind: 'COMPLAINT', id: c.id, label: `${c.projectName} · RESOLVED` },
      };
    },
  });

  registry.register({
    name: 'complaints_reopen',
    description: 'Reopen a RESOLVED complaint with a reason.',
    section: 'complaints',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        complaintId: { type: 'string' },
        reason: { type: 'string' },
      },
      required: ['complaintId', 'reason'],
      additionalProperties: false,
    },
    schema: z
      .object({
        complaintId: z.string().min(1),
        reason: z.string().trim().min(1).max(500),
      })
      .strict(),
    execute: async (args, ctx) => {
      const c = await deps.complaints.reopenComplaint(
        ctx.actor,
        args.complaintId,
        { reason: args.reason },
        { idempotencyKey: ctx.idempotencyKey },
      );
      return {
        summary: `Reopened complaint on "${c.projectName}"`,
        data: c,
        targetRef: { kind: 'COMPLAINT', id: c.id, label: c.projectName },
      };
    },
  });

  registry.register({
    name: 'complaints_close',
    description: 'Close a RESOLVED complaint permanently (requires user approval).',
    section: 'complaints',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_APPROVAL',
    preview: (args) => `Close complaint ${args.complaintId}`,
    parameters: {
      type: 'object',
      properties: {
        complaintId: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['complaintId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        complaintId: z.string().min(1),
        note: z.string().trim().min(1).max(500).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const c = await deps.complaints.closeComplaint(
        ctx.actor,
        args.complaintId,
        { ...(args.note ? { note: args.note } : {}) },
        { idempotencyKey: ctx.idempotencyKey },
      );
      return {
        summary: `Closed complaint on "${c.projectName}"`,
        data: c,
        targetRef: { kind: 'COMPLAINT', id: c.id, label: `${c.projectName} · CLOSED` },
      };
    },
  });
}
