import {
  HR_POLICY_TYPES,
  HR_SCOPE_LEVELS,
  LEAVE_REQUEST_STATUSES,
  STOCK_MOVEMENT_TYPES,
  STOCK_UNITS,
  dateStringSchema,
  hrPolicyTypeSchema,
  hrScopeLevelSchema,
  monthStringSchema,
  stockMovementTypeSchema,
  stockUnitSchema,
} from '@vastu/contracts';
import { z } from 'zod';
import type { HrPublicContract } from '@/modules/hr/hr.public.js';
import type { StocksPublicContract } from '@/modules/stocks/stocks.public.js';
import { can, permission } from '@/shared/access/permissions.js';
import { reportTime } from '../services/reportTime.js';
import type { ToolRegistry } from '../services/toolRegistry.js';

export function registerHrAndStocksTools(
  registry: ToolRegistry,
  deps: { hr: HrPublicContract; stocks: StocksPublicContract; timeZone?: string },
): void {
  const timeZone = deps.timeZone ?? 'Asia/Kolkata';
  const { attendance } = reportTime(timeZone);
  registry.register({
    name: 'hr_attendance_my_month',
    description: "Get the caller's own monthly attendance calendar.",
    section: 'attendance',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'YYYY-MM (defaults to current month)' },
      },
      additionalProperties: false,
    },
    schema: z.object({ month: monthStringSchema.optional() }).strict(),
    execute: async (args, ctx) => {
      const sheet = await deps.hr.getMyAttendanceMonth(ctx.actor, args.month);
      return {
        summary: `Loaded attendance for ${sheet.month} (${sheet.presentDays}/${sheet.workingDays} days)`,
        data: { ...sheet, timeZone, days: sheet.days.map(attendance) },
      };
    },
  });

  registry.register({
    name: 'hr_attendance_latest',
    description: 'Find the last recorded attendance or punch for one employee across all history, even beyond 31 days. Use their full name or verified employee ID.',
    section: 'attendance',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    actorGuard: (actor) => permission(actor.role, 'attendance').scope === 'ALL',
    parameters: {
      type: 'object',
      properties: { employee: { type: 'string', description: 'Full staff name or CRM user ID' } },
      required: ['employee'],
      additionalProperties: false,
    },
    schema: z.object({ employee: z.string().trim().min(1).max(160) }).strict(),
    execute: async ({ employee }) => {
      const { matches, punch } = await deps.hr.latestStaffPunch(employee);
      const status = !matches.length ? 'NOT_FOUND' : matches.length > 1 ? 'AMBIGUOUS'
        : punch ? 'FOUND' : 'NO_RECORDED_PUNCH';
      return {
        summary: status === 'FOUND' ? `Latest recorded attendance on ${punch!.date}`
          : status === 'NO_RECORDED_PUNCH' ? 'No recorded attendance punch'
          : status === 'AMBIGUOUS' ? 'Multiple employees match' : 'Employee not found',
        data: { status, matches, timeZone, latestAttendance: punch ? attendance(punch) : null },
      };
    },
  });

  registry.register({
    name: 'hr_attendance_board',
    description: "Get everyone's daily attendance board (Admin / HR with ALL attendance scope).",
    section: 'attendance',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    actorGuard: (actor) =>
      can(actor.role, 'attendance', 'VIEW') &&
      permission(actor.role, 'attendance').scope === 'ALL',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (defaults to today)' },
      },
      additionalProperties: false,
    },
    schema: z.object({ date: dateStringSchema.optional() }).strict(),
    execute: async (args) => {
      const board = await deps.hr.getAttendanceBoard(args.date);
      return {
        summary: `Attendance board for ${board.date}: ${board.counts.present} present, ${board.counts.absent} absent`,
        data: {
          ...board, timeZone,
          items: board.items.map((item) => ({ ...item, day: attendance(item.day) })),
        },
      };
    },
  });

  registry.register({
    name: 'hr_attendance_set_day',
    description: 'Set or correct one staff member attendance day (Admin / HR).',
    section: 'attendance',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    actorGuard: (actor) =>
      can(actor.role, 'attendance', 'EDIT') &&
      permission(actor.role, 'attendance').scope === 'ALL',
    parameters: {
      type: 'object',
      properties: {
        userId: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        inAt: { type: 'string', description: 'ISO-8601 timestamp with offset' },
        outAt: { type: ['string', 'null'], description: 'ISO-8601 timestamp with offset or null' },
        note: { type: 'string' },
      },
      required: ['userId', 'date', 'inAt'],
      additionalProperties: false,
    },
    schema: z
      .object({
        userId: z.string().min(1),
        date: dateStringSchema,
        inAt: z.string().datetime({ offset: true }),
        outAt: z.string().datetime({ offset: true }).nullable().optional(),
        note: z.string().trim().min(1).max(200).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const day = await deps.hr.setAttendanceDay(ctx.actor, args.userId, args.date, {
        inAt: args.inAt,
        ...(args.outAt !== undefined ? { outAt: args.outAt } : {}),
        ...(args.note ? { note: args.note } : {}),
      });
      return {
        summary: `Saved attendance on ${args.date} for user ${args.userId}`,
        data: { ...attendance(day), timeZone },
        targetRef: { kind: 'EMPLOYEE', id: args.userId, label: args.date },
      };
    },
  });

  registry.register({
    name: 'hr_leave_list_or_balance',
    description: 'View leave balances for a user or list leave requests (mine, inbox, or all).',
    section: 'leave',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['BALANCE', 'REQUESTS'] },
        userId: { type: 'string', description: 'Defaults to caller id for BALANCE.' },
        view: { type: 'string', enum: ['mine', 'inbox', 'all'] },
        status: { type: 'string', enum: [...LEAVE_REQUEST_STATUSES] },
      },
      required: ['mode'],
      additionalProperties: false,
    },
    schema: z
      .object({
        mode: z.enum(['BALANCE', 'REQUESTS']),
        userId: z.string().min(1).optional(),
        view: z.enum(['mine', 'inbox', 'all']).default('mine'),
        status: z.enum(LEAVE_REQUEST_STATUSES).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      if (args.mode === 'BALANCE') {
        const targetId = args.userId ?? ctx.actor.id;
        const leave = await deps.hr.getPersonLeave(ctx.actor, targetId);
        return {
          summary: `Loaded leave balances for ${leave.name}`,
          data: leave,
          targetRef: { kind: 'EMPLOYEE', id: leave.userId, label: leave.name },
        };
      }
      const items = await deps.hr.listLeaveRequests(ctx.actor, args.view, args.status);
      return {
        summary: `Listed ${items.length} leave request(s) (${args.view})`,
        data: { items, total: items.length },
      };
    },
  });

  registry.register({
    name: 'hr_leave_manage',
    description: 'Submit a leave request (REQUEST) or approve/reject a pending leave request (DECIDE).',
    section: 'leave',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['REQUEST', 'DECIDE'] },
        typeCode: { type: 'string' },
        from: { type: 'string', description: 'YYYY-MM-DD' },
        to: { type: 'string', description: 'YYYY-MM-DD' },
        halfDay: { type: 'boolean' },
        reason: { type: 'string' },
        requestId: { type: 'string' },
        decision: { type: 'string', enum: ['APPROVE', 'REJECT'] },
        note: { type: 'string' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    schema: z
      .object({
        action: z.enum(['REQUEST', 'DECIDE']),
        typeCode: z.string().min(1).max(8).optional(),
        from: dateStringSchema.optional(),
        to: dateStringSchema.optional(),
        halfDay: z.boolean().default(false),
        reason: z.string().trim().min(3).max(300).optional(),
        requestId: z.string().min(1).optional(),
        decision: z.enum(['APPROVE', 'REJECT']).optional(),
        note: z.string().trim().max(300).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      if (args.action === 'REQUEST') {
        if (!args.typeCode || !args.from || !args.to || !args.reason) {
          throw new Error('typeCode, from, to, and reason are required for REQUEST');
        }
        const req = await deps.hr.requestLeave(ctx.actor, {
          typeCode: args.typeCode,
          from: args.from,
          to: args.to,
          halfDay: args.halfDay,
          reason: args.reason,
        });
        return {
          summary: `Submitted ${req.typeCode} leave request (${req.from}..${req.to})`,
          data: req,
        };
      }
      if (!args.requestId || !args.decision) {
        throw new Error('requestId and decision are required for DECIDE');
      }
      const decided = await deps.hr.decideLeave(
        ctx.actor,
        args.requestId,
        args.decision,
        args.note ?? null,
      );
      return {
        summary: `${args.decision === 'APPROVE' ? 'Approved' : 'Rejected'} leave request for ${decided.userName}`,
        data: decided,
      };
    },
  });

  registry.register({
    name: 'hr_salary_sheet_get',
    description: 'Read a monthly salary sheet or monthly sales targets.',
    section: 'salary',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'YYYY-MM' },
        includeTargets: { type: 'boolean' },
      },
      required: ['month'],
      additionalProperties: false,
    },
    schema: z
      .object({
        month: monthStringSchema,
        includeTargets: z.boolean().default(false),
      })
      .strict(),
    execute: async (args) => {
      const [sheet, targets] = await Promise.all([
        deps.hr.getSalarySheet(args.month),
        args.includeTargets ? deps.hr.getTargetsSheet(args.month) : Promise.resolve(null),
      ]);
      return {
        summary: `Loaded salary sheet for ${args.month} (${sheet.rows.length} staff)`,
        data: { sheet, ...(targets ? { targets } : {}) },
      };
    },
  });

  registry.register({
    name: 'hr_salary_draft',
    description:
      'Generate/recompute a draft salary sheet, edit one draft salary row, or set a monthly sales target.',
    section: 'salary',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'YYYY-MM' },
        action: { type: 'string', enum: ['GENERATE', 'EDIT_ROW', 'SET_TARGET'] },
        userId: { type: 'string' },
        payable: { type: 'number' },
        note: { type: ['string', 'null'] },
        targetAmount: { type: 'number' },
      },
      required: ['month', 'action'],
      additionalProperties: false,
    },
    schema: z
      .object({
        month: monthStringSchema,
        action: z.enum(['GENERATE', 'EDIT_ROW', 'SET_TARGET']),
        userId: z.string().min(1).optional(),
        payable: z.number().int().min(0).max(100_000_000).optional(),
        note: z.string().trim().min(1).max(240).nullable().optional(),
        targetAmount: z.number().int().min(0).max(1_000_000_000).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      if (args.action === 'GENERATE') {
        const sheet = await deps.hr.generateSalarySheet(args.month);
        return {
          summary: `Generated draft salary sheet for ${args.month}`,
          data: sheet,
        };
      }
      if (args.action === 'EDIT_ROW') {
        if (!args.userId || args.payable === undefined) {
          throw new Error('userId and payable are required for EDIT_ROW');
        }
        const sheet = await deps.hr.editSalaryRow(ctx.actor.id, args.month, args.userId, {
          payable: args.payable,
          ...(args.note !== undefined ? { note: args.note } : {}),
        });
        return {
          summary: `Updated draft payable for user ${args.userId} in ${args.month}`,
          data: sheet,
          targetRef: { kind: 'EMPLOYEE', id: args.userId, label: args.month },
        };
      }
      if (!args.userId || args.targetAmount === undefined) {
        throw new Error('userId and targetAmount are required for SET_TARGET');
      }
      const targets = await deps.hr.setTarget(
        ctx.actor.id,
        args.month,
        args.userId,
        args.targetAmount,
      );
      return {
        summary: `Set ₹${args.targetAmount} sales target for user ${args.userId} (${args.month})`,
        data: targets,
        targetRef: { kind: 'EMPLOYEE', id: args.userId, label: `Target ${args.month}` },
      };
    },
  });

  registry.register({
    name: 'hr_salary_finalize',
    description: 'Finalize a monthly salary sheet, locking the month (requires user approval).',
    section: 'salary',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_APPROVAL',
    preview: (args) => `Finalize salary sheet for ${args.month}`,
    parameters: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'YYYY-MM' },
      },
      required: ['month'],
      additionalProperties: false,
    },
    schema: z.object({ month: monthStringSchema }).strict(),
    execute: async (args, ctx) => {
      const sheet = await deps.hr.finalizeSalarySheet(ctx.actor.id, args.month);
      return {
        summary: `Finalized salary sheet for ${args.month}`,
        data: sheet,
      };
    },
  });

  registry.register({
    name: 'hr_policies_list',
    description: 'List HR policies (statutory EPF/ESI/PT, probation, payCycle, weeklyOff, attendance, leaveYear, incomeTax, overtime).',
    section: 'hrSettings',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    schema: z.object({}).strict(),
    execute: async () => {
      const policies = await deps.hr.listPolicies();
      return {
        summary: `Loaded ${policies.length} HR policies`,
        data: { policies },
      };
    },
  });

  registry.register({
    name: 'hr_policy_save',
    description: 'Save a dated HR policy version (requires user approval).',
    section: 'hrSettings',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_APPROVAL',
    preview: (args) => `Update HR policy "${args.type}" effective from ${args.effectiveFrom}`,
    parameters: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: [...HR_POLICY_TYPES] },
        effectiveFrom: { type: 'string', description: 'YYYY-MM-DD' },
        payload: { type: 'object' },
        scopeLevel: { type: 'string', enum: [...HR_SCOPE_LEVELS] },
        scopeRef: { type: ['string', 'null'] },
        note: { type: ['string', 'null'] },
      },
      required: ['type', 'effectiveFrom', 'payload'],
      additionalProperties: false,
    },
    schema: z
      .object({
        type: hrPolicyTypeSchema,
        effectiveFrom: dateStringSchema,
        payload: z.record(z.unknown()),
        scopeLevel: hrScopeLevelSchema.default('ORG'),
        scopeRef: z.string().trim().max(64).nullable().default(null),
        note: z.string().trim().max(300).nullable().default(null),
      })
      .strict(),
    execute: async (args, ctx) => {
      const policy = await deps.hr.savePolicy(ctx.actor.id, args.type, {
        effectiveFrom: args.effectiveFrom,
        payload: args.payload,
        scope: { level: args.scopeLevel, ref: args.scopeLevel === 'ORG' ? null : args.scopeRef },
        note: args.note,
      });
      return {
        summary: `Saved HR policy "${args.type}" from ${args.effectiveFrom}`,
        data: policy,
      };
    },
  });

  registry.register({
    name: 'stocks_list',
    description: 'Search and filter inventory stock items and summary counts.',
    section: 'stocks',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        category: { type: 'string' },
        lowOnly: { type: 'boolean' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        search: z.string().trim().min(1).optional(),
        category: z.string().trim().min(1).optional(),
        lowOnly: z.boolean().default(false),
        limit: z.number().int().min(1).max(100).default(30),
      })
      .strict(),
    execute: async (args) => {
      const [page, summary] = await Promise.all([
        deps.stocks.listItems({
          page: 1,
          pageSize: args.limit,
          sortOrder: 'asc',
          lowOnly: args.lowOnly,
          includeArchived: false,
          ...(args.search ? { search: args.search } : {}),
          ...(args.category ? { category: args.category } : {}),
        }),
        deps.stocks.getSummary(),
      ]);
      return {
        summary: `Listed ${page.items.length} stock item(s) (${summary.low} low, ${summary.out} out)`,
        data: { ...page, summary },
      };
    },
  });

  registry.register({
    name: 'stocks_upsert_item',
    description: 'Create a new inventory stock item or update an existing stock item metadata/minLevel.',
    section: 'stocks',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        itemId: { type: 'string', description: 'Omit to create a new stock item.' },
        name: { type: 'string' },
        category: { type: ['string', 'null'] },
        unit: { type: 'string', enum: [...STOCK_UNITS] },
        minLevel: { type: 'number' },
        openingQuantity: { type: 'number' },
        archived: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        itemId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
        name: z.string().trim().min(1).max(120).optional(),
        category: z.string().trim().max(60).nullable().optional(),
        unit: stockUnitSchema.optional(),
        minLevel: z.number().finite().min(0).max(1_000_000).optional(),
        openingQuantity: z.number().finite().min(0).max(1_000_000).default(0),
        archived: z.boolean().optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      if (!args.itemId) {
        if (!args.name || !args.unit) {
          throw new Error('name and unit are required when creating a stock item');
        }
        const item = await deps.stocks.createItem(ctx.actor, {
          name: args.name,
          category: args.category ?? null,
          unit: args.unit,
          rate: null,
          minLevel: args.minLevel ?? 0,
          openingQuantity: args.openingQuantity,
        });
        return {
          summary: `Created stock item "${item.name}" (${item.quantity} ${item.unit})`,
          data: item,
          targetRef: { kind: 'STOCK', id: item.id, label: item.name },
        };
      }
      const item = await deps.stocks.updateItem(args.itemId, {
        ...(args.name !== undefined ? { name: args.name } : {}),
        ...(args.category !== undefined ? { category: args.category } : {}),
        ...(args.unit !== undefined ? { unit: args.unit } : {}),
        ...(args.minLevel !== undefined ? { minLevel: args.minLevel } : {}),
        ...(args.archived !== undefined ? { archived: args.archived } : {}),
      }, ctx.actor);
      return {
        summary: `Updated stock item "${item.name}"`,
        data: item,
        targetRef: { kind: 'STOCK', id: item.id, label: item.name },
      };
    },
  });

  registry.register({
    name: 'stocks_record_movement',
    description:
      'Record stock IN (received), OUT (used/issued), or ADJUST (physical recount overwrite — requires approval).',
    section: 'stocks',
    requiredLevel: 'EDIT',
    riskTier: (args) => (args.type === 'ADJUST' ? 'WRITE_APPROVAL' : 'WRITE_STANDARD'),
    preview: (args) => `Adjust stock item ${args.itemId} counted balance to ${args.quantity}`,
    parameters: {
      type: 'object',
      properties: {
        itemId: { type: 'string' },
        type: { type: 'string', enum: [...STOCK_MOVEMENT_TYPES] },
        quantity: { type: 'number' },
        note: { type: 'string' },
      },
      required: ['itemId', 'type', 'quantity'],
      additionalProperties: false,
    },
    schema: z
      .object({
        itemId: z.string().regex(/^[a-f\d]{24}$/i),
        type: stockMovementTypeSchema,
        quantity: z.number().finite().min(0).max(1_000_000),
        note: z.string().trim().max(300).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const res = await deps.stocks.recordMovement(ctx.actor, args.itemId, {
        type: args.type,
        quantity: args.quantity,
        note: args.note ?? null,
      });
      return {
        summary: `Recorded stock ${args.type} (${args.quantity} ${res.item.unit}) on "${res.item.name}" -> balance ${res.item.quantity}`,
        data: res,
        targetRef: { kind: 'STOCK', id: res.item.id, label: res.item.name },
      };
    },
  });
}
