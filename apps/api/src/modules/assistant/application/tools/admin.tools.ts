import {
  ACCESS_LEVELS,
  ACCESS_SCOPES,
  ATTENDANCE_TYPES,
  EMPLOYMENT_TYPES,
  PAY_BASES,
  SECTIONS,
  SETTING_KEYS,
  STAFF_ROLES,
  accessLevelSchema,
  accessScopeSchema,
  attendanceTypeSchema,
  employmentTypeSchema,
  payBasisSchema,
  phoneSchema,
  sectionSchema,
  staffRoleSchema,
  weeklyOffRuleSchema,
} from '@vastu/contracts';
import { z } from 'zod';
import type { AccessPublicContract } from '@/modules/access/access.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { SettingsAdminPublicContract } from '@/modules/settings/settings.public.js';
import type { ToolRegistry } from '../services/toolRegistry.js';

export function registerAdminTools(
  registry: ToolRegistry,
  deps: {
    identity: IdentityPublicContract;
    access: AccessPublicContract;
    settings: SettingsAdminPublicContract;
  },
): void {
  registry.register({
    name: 'admin_users_list',
    description: 'Search and filter staff user accounts, onboarding drafts, and designations.',
    section: 'employees',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        role: { type: 'string', enum: [...STAFF_ROLES] },
        active: { type: 'boolean' },
        includeDesignations: { type: 'boolean' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        search: z.string().trim().min(1).optional(),
        role: staffRoleSchema.optional(),
        active: z.boolean().optional(),
        includeDesignations: z.boolean().default(false),
        limit: z.number().int().min(1).max(100).default(30),
      })
      .strict(),
    execute: async (args, ctx) => {
      const [users, designations] = await Promise.all([
        deps.identity.listStaffUsers(ctx.actor, {
          page: 1,
          pageSize: args.limit,
          ...(args.search ? { search: args.search } : {}),
          ...(args.role ? { role: args.role } : {}),
          ...(args.active !== undefined ? { active: args.active } : {}),
        }),
        args.includeDesignations ? deps.identity.listDesignations(false) : Promise.resolve(null),
      ]);
      return {
        summary: `Listed ${users.items.length} staff account(s) (of ${users.total})`,
        data: { ...users, ...(designations ? { designations } : {}) },
      };
    },
  });

  registry.register({
    name: 'admin_onboarding_draft_create',
    description: 'Create an inactive staff onboarding draft (Step 1 of HR/Admin onboarding).',
    section: 'employees',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        phone: { type: 'string' },
      },
      required: ['name', 'phone'],
      additionalProperties: false,
    },
    schema: z
      .object({
        name: z.string().trim().min(1),
        phone: phoneSchema,
      })
      .strict(),
    execute: async (args, ctx) => {
      const draft = await deps.identity.createOnboardingDraft(ctx.actor, args);
      return {
        summary: `Created onboarding draft for "${draft.name}" (${draft.phone})`,
        data: draft,
        targetRef: { kind: 'EMPLOYEE', id: draft.id, label: draft.name },
      };
    },
  });

  registry.register({
    name: 'admin_designation_create',
    description: 'Create a staff designation mapped to a CRM department role.',
    section: 'employees',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        role: { type: 'string', enum: [...STAFF_ROLES] },
      },
      required: ['name', 'role'],
      additionalProperties: false,
    },
    schema: z
      .object({
        name: z.string().trim().min(1).max(60),
        role: staffRoleSchema,
      })
      .strict(),
    execute: async (args, ctx) => {
      const des = await deps.identity.createDesignation(ctx.actor, args.name, args.role);
      return {
        summary: `Created designation "${des.name}" (${des.role})`,
        data: des,
      };
    },
  });

  registry.register({
    name: 'admin_user_update',
    description:
      'Update a staff user account (role, active/inactive, isLead, designation, pay/attendance). Always requires user approval and enforces HR / Super-Admin rules.',
    section: 'employees',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_APPROVAL',
    preview: async (args) => {
      const [user] = await deps.identity.getUserSummaries([args.userId]);
      if (!user) throw new Error('Staff user not found.');
      const change = args.active === false ? 'Deactivate' : args.active === true ? 'Activate' : 'Update';
      return `${change} ${user.name} (${user.role})`;
    },
    parameters: {
      type: 'object',
      properties: {
        userId: { type: 'string' },
        name: { type: 'string' },
        role: { type: 'string', enum: [...STAFF_ROLES] },
        isLead: { type: 'boolean' },
        designation: { type: 'string' },
        attendanceType: { type: 'string', enum: [...ATTENDANCE_TYPES] },
        fixedSalary: { type: 'number' },
        employmentType: { type: 'string', enum: [...EMPLOYMENT_TYPES] },
        payBasis: { type: ['string', 'null'], enum: [...PAY_BASES, null] },
        dailyRate: { type: 'number' },
        weeklyOff: { type: ['string', 'null'] },
        active: { type: 'boolean' },
      },
      required: ['userId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        userId: z.string().min(1),
        name: z.string().trim().min(1).optional(),
        role: staffRoleSchema.optional(),
        isLead: z.boolean().optional(),
        designation: z.string().trim().min(1).optional(),
        attendanceType: attendanceTypeSchema.optional(),
        fixedSalary: z.number().min(0).optional(),
        employmentType: employmentTypeSchema.optional(),
        payBasis: payBasisSchema.nullable().optional(),
        dailyRate: z.number().int().min(0).optional(),
        weeklyOff: weeklyOffRuleSchema.nullable().optional(),
        active: z.boolean().optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const { userId, ...patch } = args;
      const updated = await deps.identity.updateStaffUser(ctx.actor, userId, patch);
      return {
        summary: `Updated staff account "${updated.name}" (${updated.role}, active=${updated.active})`,
        data: updated,
        targetRef: { kind: 'EMPLOYEE', id: updated.id, label: updated.name },
      };
    },
  });

  registry.register({
    name: 'admin_settings_and_access_get',
    description: 'Read company/CRM settings and the role permission matrix.',
    section: 'settings',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        includeAccessMatrix: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    schema: z.object({ includeAccessMatrix: z.boolean().default(true) }).strict(),
    execute: async (args) => {
      const [settings, access] = await Promise.all([
        deps.settings.listAll(),
        args.includeAccessMatrix ? deps.access.getMatrix() : Promise.resolve(null),
      ]);
      return {
        summary: `Loaded ${settings.length} setting(s)${access ? ' and permission matrix' : ''}`,
        data: { settings, ...(access ? { access } : {}) },
      };
    },
  });

  registry.register({
    name: 'admin_access_matrix_update',
    description:
      'Update one cell (role + section -> level + scope) in the CRM PermissionMatrix (Admin only, requires approval).',
    section: 'settings',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_APPROVAL',
    actorGuard: (actor) => actor.role === 'ADMIN',
    preview: (args) =>
      `Set ${args.role} access on "${args.section}" to ${args.level} (${args.scope})`,
    parameters: {
      type: 'object',
      properties: {
        role: { type: 'string', enum: [...STAFF_ROLES] },
        section: { type: 'string', enum: [...SECTIONS] },
        level: { type: 'string', enum: [...ACCESS_LEVELS] },
        scope: { type: 'string', enum: [...ACCESS_SCOPES] },
      },
      required: ['role', 'section', 'level', 'scope'],
      additionalProperties: false,
    },
    schema: z
      .object({
        role: staffRoleSchema,
        section: sectionSchema,
        level: accessLevelSchema,
        scope: accessScopeSchema,
      })
      .strict(),
    execute: async (args, ctx) => {
      const current = await deps.access.getMatrix();
      const next = structuredClone(current.matrix);
      next[args.role][args.section] = { level: args.level, scope: args.scope };
      const saved = await deps.access.saveMatrix(ctx.actor.id, next);
      return {
        summary: `Updated ${args.role}.${args.section} permission to ${args.level} (${args.scope})`,
        data: saved,
      };
    },
  });

  registry.register({
    name: 'admin_settings_update',
    description: `Update one or more CRM settings (${SETTING_KEYS.join(', ')}). Requires user approval.`,
    section: 'settings',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_APPROVAL',
    preview: (args) => `Update CRM settings: ${Object.keys(args.values).join(', ')}`,
    parameters: {
      type: 'object',
      properties: {
        values: {
          type: 'object',
          additionalProperties: { type: ['boolean', 'number', 'string'] },
        },
      },
      required: ['values'],
      additionalProperties: false,
    },
    schema: z
      .object({
        values: z
          .record(z.string(), z.union([z.boolean(), z.number(), z.string()]))
          .refine((v) => Object.keys(v).length > 0, 'Provide at least one setting key'),
      })
      .strict(),
    execute: async (args, ctx) => {
      const updated = await deps.settings.updateValues(ctx.actor.id, args.values);
      return {
        summary: `Updated ${Object.keys(args.values).length} CRM setting(s)`,
        data: { settings: updated },
      };
    },
  });
}
