import {
  DESIGN_STAGES,
  OPS_ITEM_KEYS,
  OPS_STAGES,
  PAYMENT_MODES,
  POST_KINDS,
  POST_VISIBILITIES,
  PROJECT_STAGES,
  PROJECT_STEPS,
  createProjectBodySchema,
  designStageSchema,
  opsItemKeySchema,
  opsStageKeySchema,
  paymentModeSchema,
  postKindSchema,
  postVisibilitySchema,
  projectStageSchema,
  projectStepSchema,
} from '@vastu/contracts';
import { z } from 'zod';
import type { OperationsPublicContract } from '@/modules/operations/operations.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { ToolRegistry } from '../services/toolRegistry.js';

export function registerProjectsAndOpsTools(
  registry: ToolRegistry,
  deps: { projects: ProjectsPublicContract; operations: OperationsPublicContract },
): void {
  registry.register({
    name: 'projects_search',
    description:
      'Search and filter authorized projects by name/customer, stage, production step, designStage, or late status.',
    section: 'projects',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        stage: { type: 'string', enum: [...PROJECT_STAGES] },
        step: { type: 'string', enum: [...PROJECT_STEPS] },
        late: { type: 'boolean' },
        designStage: { type: 'string', enum: [...DESIGN_STAGES] },
        customerId: { type: 'string' },
        leadId: { type: 'string' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        search: z.string().trim().min(1).optional(),
        stage: projectStageSchema.optional(),
        step: projectStepSchema.optional(),
        late: z.boolean().optional(),
        designStage: designStageSchema.optional(),
        customerId: z.string().min(1).optional(),
        leadId: z.string().min(1).optional(),
        limit: z.number().int().min(1).max(100).default(25),
      })
      .strict(),
    execute: async (args, ctx) => {
      const res = await deps.projects.listProjects(ctx.actor, {
        page: 1,
        pageSize: args.limit,
        ...(args.search ? { search: args.search } : {}),
        ...(args.stage ? { stage: args.stage } : {}),
        ...(args.step ? { step: args.step } : {}),
        ...(args.late !== undefined ? { late: args.late } : {}),
        ...(args.designStage ? { designStage: args.designStage } : {}),
        ...(args.customerId ? { customerId: args.customerId } : {}),
        ...(args.leadId ? { leadId: args.leadId } : {}),
      });
      return {
        summary: `Found ${res.items.length} project(s) (of ${res.total})`,
        data: res,
        verifiedRefs: res.items.map((p) => ({
          kind: 'PROJECT' as const,
          id: p.id,
          label: p.name,
        })),
      };
    },
  });

  registry.register({
    name: 'projects_create',
    description:
      'Create a new project for an existing customerId or leadId (provide exactly one of customerId or leadId).',
    section: 'projects',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        customerId: { type: 'string' },
        leadId: { type: 'string' },
        name: { type: 'string' },
        siteAddress: { type: 'string' },
        value: { type: 'number', description: 'Whole rupees.' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    schema: createProjectBodySchema,
    execute: async (args, ctx) => {
      const created = await deps.projects.createProject(ctx.actor, args, {
        idempotencyKey: ctx.idempotencyKey,
      });
      return {
        summary: `Created project "${created.name}"`,
        data: created,
        targetRef: { kind: 'PROJECT', id: created.id, label: created.name },
      };
    },
  });

  registry.register({
    name: 'projects_get',
    description: 'Get full details and recent feed posts for an authorized project.',
    section: 'projects',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        postsLimit: { type: 'number' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        postsLimit: z.number().int().min(1).max(50).default(10),
      })
      .strict(),
    execute: async (args, ctx) => {
      const [project, posts] = await Promise.all([
        deps.projects.getProject(ctx.actor, args.projectId),
        deps.projects.listPosts(ctx.actor, args.projectId, { limit: args.postsLimit }),
      ]);
      return {
        summary: `Loaded project "${project.name}" (${project.stage})`,
        data: { project, recentPosts: posts.items },
        targetRef: { kind: 'PROJECT', id: project.id, label: project.name },
        verifiedRefs: posts.items.map((po) => ({
          kind: 'POST' as const,
          id: project.id,
          subId: po.id,
          label: `${po.visibility} post`,
        })),
      };
    },
  });

  registry.register({
    name: 'projects_update',
    description: 'Update an authorized project name, siteAddress, or order value.',
    section: 'projects',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        name: { type: 'string' },
        siteAddress: { type: ['string', 'null'] },
        value: { type: ['number', 'null'] },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        name: z.string().trim().min(1).max(160).optional(),
        siteAddress: z.string().trim().min(1).max(500).nullable().optional(),
        value: z.number().int().min(0).max(10_000_000_000).nullable().optional(),
      })
      .strict()
      .refine(
        (v) => v.name !== undefined || v.siteAddress !== undefined || v.value !== undefined,
        'Provide at least one field to update',
      ),
    execute: async (args, ctx) => {
      const updated = await deps.projects.updateProject(ctx.actor, args.projectId, {
        ...(args.name !== undefined ? { name: args.name } : {}),
        ...(args.siteAddress !== undefined ? { siteAddress: args.siteAddress } : {}),
        ...(args.value !== undefined ? { value: args.value } : {}),
      });
      return {
        summary: `Updated project "${updated.name}"`,
        data: updated,
        targetRef: { kind: 'PROJECT', id: updated.id, label: updated.name },
      };
    },
  });

  registry.register({
    name: 'projects_change_design_stage',
    description:
      'Advance or update a project design stage (NOT_STARTED, IN_DESIGN, SHARED, APPROVED).',
    section: 'projects',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        designStage: { type: 'string', enum: [...DESIGN_STAGES] },
      },
      required: ['projectId', 'designStage'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        designStage: designStageSchema,
      })
      .strict(),
    execute: async (args, ctx) => {
      const updated = await deps.projects.changeDesignStage(
        ctx.actor,
        args.projectId,
        args.designStage,
      );
      return {
        summary: `Set design stage on "${updated.name}" to ${updated.designStage}`,
        data: updated,
        targetRef: { kind: 'PROJECT', id: updated.id, label: updated.name },
      };
    },
  });

  registry.register({
    name: 'projects_post_update',
    description:
      'Post an update on a project feed. Defaults to TEAM visibility; CLIENT visibility reaches the customer and requires approval.',
    section: 'projects',
    requiredLevel: 'EDIT',
    riskTier: (args) => (args.visibility === 'CLIENT' ? 'WRITE_APPROVAL' : 'WRITE_STANDARD'),
    preview: (args) =>
      `Post ${args.visibility} update on project ${args.projectId}: "${args.text.slice(0, 80)}"`,
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        text: { type: 'string' },
        visibility: { type: 'string', enum: [...POST_VISIBILITIES] },
        kind: { type: 'string', enum: [...POST_KINDS] },
      },
      required: ['projectId', 'text'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        text: z.string().trim().min(1).max(5000),
        visibility: postVisibilitySchema.default('TEAM'),
        kind: postKindSchema.default('UPDATE'),
      })
      .strict(),
    execute: async (args, ctx) => {
      const post = await deps.projects.createPost(
        ctx.actor,
        args.projectId,
        {
          text: args.text,
          images: [],
          visibility: args.visibility,
          kind: args.kind,
        },
        { idempotencyKey: ctx.idempotencyKey },
      );
      return {
        summary: `Posted ${post.visibility} update on project ${args.projectId}`,
        data: post,
        targetRef: {
          kind: 'POST',
          id: args.projectId,
          subId: post.id,
          label: `${post.visibility} feed post`,
        },
      };
    },
  });

  registry.register({
    name: 'projects_close',
    description:
      'Close a completed project (handover). Always requires user approval and a Final Delivery post.',
    section: 'projects',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_APPROVAL',
    preview: (args) => `Close project ${args.projectId}`,
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
    schema: z.object({ projectId: z.string().min(1) }).strict(),
    execute: async (args, ctx) => {
      await deps.projects.closeProject(ctx.actor, args.projectId);
      return {
        summary: `Closed project ${args.projectId}`,
        data: { projectId: args.projectId, closed: true },
        targetRef: { kind: 'PROJECT', id: args.projectId, label: args.projectId },
      };
    },
  });

  registry.register({
    name: 'ops_list_queue',
    description: 'List production and operations queue cards (mine or all, optional stage or lateOnly).',
    section: 'production',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['mine', 'all'] },
        stage: { type: 'string', enum: [...OPS_STAGES] },
        lateOnly: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        view: z.enum(['mine', 'all']).default('mine'),
        stage: opsStageKeySchema.optional(),
        lateOnly: z.boolean().optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const items = await deps.operations.listBoard(ctx.actor, {
        view: args.view,
        ...(args.stage ? { stage: args.stage } : {}),
        ...(args.lateOnly !== undefined ? { lateOnly: args.lateOnly } : {}),
      });
      return {
        summary: `Listed ${items.length} operations queue item(s)`,
        data: { items, total: items.length },
        verifiedRefs: items.map((op) => ({
          kind: 'OPS' as const,
          id: op.projectId,
          label: op.projectName,
        })),
      };
    },
  });

  registry.register({
    name: 'ops_get_project',
    description: 'Get full production and operations tracker stages, items, forecasts, and open requirements for a project.',
    section: 'production',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
    schema: z.object({ projectId: z.string().min(1) }).strict(),
    execute: async (args, ctx) => {
      const ops = await deps.operations.getProjectOps(ctx.actor, args.projectId);
      return {
        summary: `Loaded operations for "${ops.projectName}" (stage: ${ops.currentStage ?? 'DONE'})`,
        data: ops,
        targetRef: { kind: 'OPS', id: ops.projectId, label: ops.projectName },
      };
    },
  });

  registry.register({
    name: 'ops_update_progress',
    description:
      'Start operations on an approved project, set/move a stage forecast date, tick/untick a stage checklist item, or mark an active stage complete.',
    section: 'production',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        action: { type: 'string', enum: ['START', 'SET_FORECAST', 'SET_ITEM', 'COMPLETE_STAGE'] },
        stage: { type: 'string', enum: [...OPS_STAGES] },
        forecastOn: { type: 'string', description: 'YYYY-MM-DD' },
        reason: { type: 'string', description: 'Required when moving an existing forecast date.' },
        item: { type: 'string', enum: [...OPS_ITEM_KEYS] },
        done: { type: 'boolean' },
        note: { type: 'string' },
      },
      required: ['projectId', 'action'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        action: z.enum(['START', 'SET_FORECAST', 'SET_ITEM', 'COMPLETE_STAGE']),
        stage: opsStageKeySchema.optional(),
        forecastOn: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
          .optional(),
        reason: z.string().trim().min(3).max(500).optional(),
        item: opsItemKeySchema.optional(),
        done: z.boolean().optional(),
        note: z.string().trim().max(1000).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      if (args.action === 'START') {
        const ops = await deps.operations.startOps(ctx.actor, args.projectId);
        return {
          summary: `Started operations for "${ops.projectName}"`,
          data: ops,
          targetRef: { kind: 'OPS', id: ops.projectId, label: ops.projectName },
        };
      }
      if (args.action === 'SET_FORECAST') {
        if (!args.stage || !args.forecastOn) {
          throw new Error('stage and forecastOn are required for SET_FORECAST');
        }
        const ops = await deps.operations.setForecast(ctx.actor, args.projectId, args.stage, {
          forecastOn: args.forecastOn,
          ...(args.reason ? { reason: args.reason } : {}),
        });
        return {
          summary: `Set ${args.stage} forecast to ${args.forecastOn} on "${ops.projectName}"`,
          data: ops,
          targetRef: { kind: 'OPS', id: ops.projectId, label: ops.projectName },
        };
      }
      if (args.action === 'SET_ITEM') {
        if (!args.stage || !args.item || args.done === undefined) {
          throw new Error('stage, item, and done are required for SET_ITEM');
        }
        const ops = await deps.operations.setItem(
          ctx.actor,
          args.projectId,
          args.stage,
          args.item,
          { done: args.done },
        );
        return {
          summary: `Marked ${args.item} ${args.done ? 'done' : 'not done'} on "${ops.projectName}"`,
          data: ops,
          targetRef: { kind: 'OPS', id: ops.projectId, label: ops.projectName },
        };
      }
      if (!args.stage) {
        throw new Error('stage is required for COMPLETE_STAGE');
      }
      const ops = await deps.operations.completeStage(ctx.actor, args.projectId, args.stage, {
        ...(args.note ? { note: args.note } : {}),
      });
      return {
        summary: `Completed stage ${args.stage} on "${ops.projectName}"`,
        data: ops,
        targetRef: { kind: 'OPS', id: ops.projectId, label: ops.projectName },
      };
    },
  });

  registry.register({
    name: 'ops_record_payment',
    description: 'Record a customer payment receipt against a project in Operations.',
    section: 'payments',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        amount: { type: 'number' },
        mode: { type: 'string', enum: [...PAYMENT_MODES] },
        paidOn: { type: 'string', description: 'YYYY-MM-DD' },
        reference: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['projectId', 'amount', 'mode'],
      additionalProperties: false,
    },
    schema: z
      .object({
        projectId: z.string().min(1),
        amount: z.number().int().positive().max(1_000_000_000),
        mode: paymentModeSchema,
        paidOn: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
          .optional(),
        reference: z.string().trim().min(1).max(100).optional(),
        note: z.string().trim().min(1).max(500).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const ops = await deps.operations.recordPayment(ctx.actor, args.projectId, {
        amount: args.amount,
        mode: args.mode,
        ...(args.paidOn ? { paidOn: args.paidOn } : {}),
        ...(args.reference ? { reference: args.reference } : {}),
        ...(args.note ? { note: args.note } : {}),
      });
      return {
        summary: `Recorded ₹${args.amount} (${args.mode}) payment on project ${args.projectId}`,
        data: ops,
        targetRef: { kind: 'OPS', id: args.projectId, label: ops.projectName ?? args.projectId },
      };
    },
  });
}
