import { z } from 'zod';
import {
  CALL_OUTCOMES,
  LEAD_PRODUCTS_OF_INTEREST,
  LEAD_SOURCES,
  LEAD_STATUSES,
  addCustomerBodySchema,
  callOutcomeSchema,
  createLeadBodySchema,
  leadProductOfInterestSchema,
  leadSourceSchema,
  leadStatusSchema,
  phoneSchema,
} from '@vastu/contracts';
import type { CustomersPublicContract } from '@/modules/customers/customers.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { ToolRegistry } from '../services/toolRegistry.js';

export function registerLeadsAndCustomersTools(
  registry: ToolRegistry,
  deps: { leads: LeadsPublicContract; customers: CustomersPublicContract },
): void {
  registry.register({
    name: 'leads_search',
    description:
      'Search or list CRM leads with optional filters (search name/phone, status, followUpDue).',
    section: 'leads',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Customer name or phone substring.' },
        status: { type: 'string', enum: [...LEAD_STATUSES] },
        followUpDue: { type: 'boolean' },
        limit: { type: 'number', description: 'Max rows (1-50).' },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        search: z.string().trim().min(1).optional(),
        status: leadStatusSchema.optional(),
        followUpDue: z.boolean().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const res = await deps.leads.searchLeads(ctx.actor, {
        page: 1,
        pageSize: args.limit ?? 20,
        ...(args.search ? { search: args.search } : {}),
        ...(args.status ? { status: [args.status] } : {}),
        ...(args.followUpDue !== undefined ? { followUpDue: args.followUpDue } : {}),
      });
      return {
        summary: `Found ${res.items.length} lead(s) (of ${res.total})`,
        data: res,
        verifiedRefs: res.items.map((l) => ({ kind: 'LEAD' as const, id: l.id, label: l.name })),
      };
    },
  });

  registry.register({
    name: 'leads_get',
    description: 'Get full details and recent timeline of a single lead by ID.',
    section: 'leads',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: { leadId: { type: 'string' } },
      required: ['leadId'],
      additionalProperties: false,
    },
    schema: z.object({ leadId: z.string().min(1) }).strict(),
    execute: async (args, ctx) => {
      const [lead, timeline] = await Promise.all([
        deps.leads.getLead(ctx.actor, args.leadId),
        deps.leads.getLeadTimeline(ctx.actor, args.leadId),
      ]);
      return {
        summary: `Loaded lead ${lead.name}`,
        data: { lead, timeline: timeline.slice(-15) },
        targetRef: { kind: 'LEAD', id: lead.id, label: lead.name },
      };
    },
  });

  registry.register({
    name: 'leads_create',
    description: 'Create a new sales lead in the CRM.',
    section: 'leads',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        phone: { type: 'string' },
        altPhone: { type: 'string' },
        email: { type: 'string' },
        city: { type: 'string' },
        notes: { type: 'string' },
        source: { type: 'string', enum: [...LEAD_SOURCES] },
        productsOfInterest: {
          type: 'array',
          items: { type: 'string', description: `Product type key, e.g. ${LEAD_PRODUCTS_OF_INTEREST.join(', ')}; the Admin can add more.` },
        },
      },
      required: ['name', 'phone', 'source'],
      additionalProperties: false,
    },
    schema: createLeadBodySchema.strict(),
    execute: async (args, ctx) => {
      const lead = await deps.leads.createLead(ctx.actor, args, {
        idempotencyKey: ctx.idempotencyKey,
      });
      return {
        summary: `Created lead ${lead.name} (${lead.phone})`,
        data: lead,
        targetRef: { kind: 'LEAD', id: lead.id, label: lead.name },
      };
    },
  });

  registry.register({
    name: 'leads_update',
    description:
      'Update a lead (notes, city, nextFollowUpAt ISO date, nextAction follow-up task, productsOfInterest).',
    section: 'leads',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        leadId: { type: 'string' },
        name: { type: 'string' },
        phone: { type: 'string' },
        city: { type: ['string', 'null'] },
        notes: { type: ['string', 'null'] },
        source: { type: 'string', enum: [...LEAD_SOURCES] },
        productsOfInterest: {
          type: 'array',
          items: { type: 'string', description: `Product type key, e.g. ${LEAD_PRODUCTS_OF_INTEREST.join(', ')}; the Admin can add more.` },
        },
        nextFollowUpAt: { type: ['string', 'null'], description: 'ISO-8601 timestamp or null.' },
        nextAction: { type: ['string', 'null'], description: 'Short follow-up description.' },
      },
      required: ['leadId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        leadId: z.string().min(1),
        name: z.string().trim().min(1).max(120).optional(),
        phone: phoneSchema.optional(),
        city: z.string().trim().min(1).max(500).nullable().optional(),
        notes: z.string().trim().min(1).max(2000).nullable().optional(),
        source: leadSourceSchema.optional(),
        productsOfInterest: z.array(leadProductOfInterestSchema).optional(),
        nextFollowUpAt: z.coerce.date().nullable().optional(),
        nextAction: z.string().trim().min(1).max(200).nullable().optional(),
      })
      .strict(),
    execute: async ({ leadId, ...patch }, ctx) => {
      const updated = await deps.leads.updateLead(ctx.actor, leadId, patch, {
        idempotencyKey: ctx.idempotencyKey,
      });
      return {
        summary: `Updated lead ${updated.name}`,
        data: updated,
        targetRef: { kind: 'LEAD', id: updated.id, label: updated.name },
      };
    },
  });

  registry.register({
    name: 'leads_assign',
    description:
      'Assign or reassign a lead to an active SALES user. Use the exact lead ID from leads_search and user ID from admin_users_list; never use a name as an ID. Pass null to unassign.',
    section: 'leads',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        leadId: { type: 'string' },
        userId: { type: ['string', 'null'] },
      },
      required: ['leadId', 'userId'],
      additionalProperties: false,
    },
    schema: z.object({ leadId: z.string().min(1), userId: z.string().min(1).nullable() }).strict(),
    execute: async (args, ctx) => {
      const updated = await deps.leads.assignLead(
        ctx.actor,
        args.leadId,
        { userId: args.userId },
        { idempotencyKey: ctx.idempotencyKey },
      );
      return {
        summary: `Assigned lead ${updated.name} to ${updated.assignedTo?.name ?? 'unassigned'}`,
        data: updated,
        targetRef: { kind: 'LEAD', id: updated.id, label: updated.name },
      };
    },
  });

  registry.register({
    name: 'leads_change_status',
    description:
      'Progress a lead to a new pipeline status. Marking LOST requires lostReason and waits for approval.',
    section: 'leads',
    requiredLevel: 'EDIT',
    riskTier: (args) => (args.status === 'LOST' ? 'WRITE_APPROVAL' : 'WRITE_STANDARD'),
    preview: (args) =>
      `Mark lead ${args.leadId} as ${args.status}${args.lostReason ? ` (${args.lostReason})` : ''}`,
    parameters: {
      type: 'object',
      properties: {
        leadId: { type: 'string' },
        status: { type: 'string', enum: [...LEAD_STATUSES] },
        note: { type: 'string' },
        lostReason: { type: 'string' },
      },
      required: ['leadId', 'status'],
      additionalProperties: false,
    },
    schema: z
      .object({
        leadId: z.string().min(1),
        status: leadStatusSchema,
        note: z.string().trim().min(1).max(1000).optional(),
        lostReason: z.string().trim().min(1).max(500).optional(),
      })
      .strict()
      .refine((v) => v.status !== 'LOST' || Boolean(v.lostReason), {
        message: 'lostReason is required when status is LOST',
        path: ['lostReason'],
      }),
    execute: async ({ leadId, ...body }, ctx) => {
      const updated = await deps.leads.changeLeadStatus(ctx.actor, leadId, body, {
        idempotencyKey: ctx.idempotencyKey,
      });
      return {
        summary: `Moved lead ${updated.name} to ${updated.status}`,
        data: updated,
        targetRef: { kind: 'LEAD', id: updated.id, label: updated.name },
      };
    },
  });

  registry.register({
    name: 'leads_record_call',
    description:
      'Log a phone call on a lead. Usually switched off ("coming soon": calls will come from the phone by themselves); when the server refuses, tell the user that and suggest a note or a status change instead.',
    section: 'leads',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        leadId: { type: 'string' },
        answered: { type: 'boolean' },
        durationSec: { type: 'number' },
        outcome: { type: 'string', enum: [...CALL_OUTCOMES] },
        note: { type: 'string' },
      },
      required: ['leadId', 'answered'],
      additionalProperties: false,
    },
    schema: z
      .object({
        leadId: z.string().min(1),
        answered: z.boolean(),
        durationSec: z.number().int().min(0).max(14_400).default(0),
        outcome: callOutcomeSchema.optional(),
        note: z.string().trim().min(1).max(1000).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const call = await deps.leads.recordCall(
        ctx.actor,
        args.leadId,
        {
          startedAt: new Date(),
          answered: args.answered,
          durationSec: args.durationSec,
          ...(args.outcome ? { outcome: args.outcome } : {}),
          ...(args.note ? { note: args.note } : {}),
        },
        { idempotencyKey: ctx.idempotencyKey },
      );
      return {
        summary: `Logged ${args.answered ? 'answered' : 'unanswered'} call on lead ${args.leadId}`,
        data: call,
        targetRef: { kind: 'LEAD', id: args.leadId, label: `Lead ${args.leadId}` },
      };
    },
  });

  registry.register({
    name: 'customers_search',
    description: 'Search or list customer accounts and their active projects.',
    section: 'customers',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        search: z.string().trim().min(1).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const res = await deps.customers.listCustomers(ctx.actor, {
        page: 1,
        pageSize: args.limit ?? 20,
        ...(args.search ? { search: args.search } : {}),
      });
      return {
        summary: `Found ${res.items.length} customer(s)`,
        data: res,
        verifiedRefs: res.items.map((c) => ({
          kind: 'CUSTOMER' as const,
          id: c.id,
          label: c.name,
        })),
      };
    },
  });

  registry.register({
    name: 'customers_get',
    description: 'Get details and projects of a customer account by ID.',
    section: 'customers',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: { customerId: { type: 'string' } },
      required: ['customerId'],
      additionalProperties: false,
    },
    schema: z.object({ customerId: z.string().min(1) }).strict(),
    execute: async (args, ctx) => {
      const customer = await deps.customers.getCustomer(ctx.actor, args.customerId);
      return {
        summary: `Loaded customer ${customer.name}`,
        data: customer,
        targetRef: { kind: 'CUSTOMER', id: customer.id, label: customer.name },
      };
    },
  });

  registry.register({
    name: 'customers_create',
    description: 'Create or link a customer account by name, phone, and optional city.',
    section: 'customers',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        phone: { type: 'string' },
        city: { type: 'string' },
      },
      required: ['name', 'phone'],
      additionalProperties: false,
    },
    schema: addCustomerBodySchema.strict(),
    execute: async (args, ctx) => {
      const customer = await deps.customers.addCustomer(ctx.actor, args, {
        idempotencyKey: ctx.idempotencyKey,
      });
      return {
        summary: `Created customer ${customer.name} (${customer.phone})`,
        data: customer,
        targetRef: { kind: 'CUSTOMER', id: customer.id, label: customer.name },
      };
    },
  });
}
