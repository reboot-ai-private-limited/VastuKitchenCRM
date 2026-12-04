import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  PROPOSAL_KINDS,
  PROPOSAL_STATUSES,
  gstRateSchema,
  proposalItemInputSchema,
  proposalKindSchema,
  proposalStatusSchema,
} from '@vastu/contracts';
import type { ProposalsPublicContract } from '@/modules/proposals/proposals.public.js';
import type { ToolRegistry } from '../services/toolRegistry.js';

export function registerProposalsTools(
  registry: ToolRegistry,
  deps: { proposals: ProposalsPublicContract },
): void {
  registry.register({
    name: 'proposals_list',
    description: 'List proposals or brochures with optional leadId, status (DRAFT/SENT), and kind filters.',
    section: 'proposals',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: {
        leadId: { type: 'string' },
        status: { type: 'string', enum: [...PROPOSAL_STATUSES] },
        kind: { type: 'string', enum: [...PROPOSAL_KINDS] },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
    schema: z
      .object({
        leadId: z.string().min(1).optional(),
        status: proposalStatusSchema.optional(),
        kind: proposalKindSchema.optional(),
        limit: z.number().int().min(1).max(50).optional(),
      })
      .strict(),
    execute: async (args, ctx) => {
      const res = await deps.proposals.listProposals(ctx.actor, {
        page: 1,
        pageSize: args.limit ?? 20,
        ...(args.leadId ? { leadId: args.leadId } : {}),
        ...(args.status ? { status: args.status } : {}),
        ...(args.kind ? { kind: args.kind } : {}),
      });
      return {
        summary: `Found ${res.items.length} proposal(s)`,
        data: res,
        verifiedRefs: res.items.map((p) => ({
          kind: 'PROPOSAL' as const,
          id: p.id,
          label: p.number,
        })),
      };
    },
  });

  registry.register({
    name: 'proposals_get',
    description: 'Get full details, line items, and seen-tracking status of a proposal by ID.',
    section: 'proposals',
    requiredLevel: 'VIEW',
    riskTier: 'READ',
    parameters: {
      type: 'object',
      properties: { proposalId: { type: 'string' } },
      required: ['proposalId'],
      additionalProperties: false,
    },
    schema: z.object({ proposalId: z.string().min(1) }).strict(),
    execute: async (args, ctx) => {
      const prop = await deps.proposals.getProposal(ctx.actor, args.proposalId);
      return {
        summary: `Loaded proposal ${prop.number}`,
        data: prop,
        targetRef: { kind: 'PROPOSAL', id: prop.id, label: prop.number },
      };
    },
  });

  registry.register({
    name: 'proposals_create_draft',
    description: 'Prepare a new draft proposal or brochure for a lead.',
    section: 'proposals',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        leadId: { type: 'string' },
        kind: { type: 'string', enum: [...PROPOSAL_KINDS] },
        title: { type: 'string' },
        siteAddress: { type: 'string' },
        quotedAmount: { type: 'number', description: 'Whole rupees for FILES proposals.' },
        discount: { type: 'number' },
        notes: { type: 'string' },
        terms: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              description: { type: 'string' },
              quantity: { type: 'number' },
              unitPrice: { type: 'number' },
            },
            required: ['title', 'quantity', 'unitPrice'],
          },
        },
      },
      required: ['leadId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        leadId: z.string().min(1),
        kind: proposalKindSchema.default('FILES'),
        title: z.string().trim().min(1).max(200).optional(),
        siteAddress: z.string().trim().min(1).max(500).optional(),
        quotedAmount: z.number().int().min(0).max(1_000_000_000).optional(),
        discount: z.number().int().min(0).max(1_000_000_000).default(0),
        gstPercent: gstRateSchema.default(0),
        notes: z.string().trim().min(1).max(2000).optional(),
        terms: z.string().trim().min(1).max(5000).optional(),
        items: z.array(proposalItemInputSchema).max(50).default([]),
      })
      .strict(),
    execute: async (args, ctx) => {
      const created = await deps.proposals.createDraft(ctx.actor, args, {
        idempotencyKey: ctx.idempotencyKey,
      });
      return {
        summary: `Prepared draft proposal ${created.number} (${created.title})`,
        data: created,
        targetRef: { kind: 'PROPOSAL', id: created.id, label: created.number },
      };
    },
  });

  registry.register({
    name: 'proposals_update_draft',
    description: 'Update an existing DRAFT proposal (title, quotedAmount, items, discount, notes, terms).',
    section: 'proposals',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_STANDARD',
    parameters: {
      type: 'object',
      properties: {
        proposalId: { type: 'string' },
        title: { type: 'string' },
        siteAddress: { type: ['string', 'null'] },
        quotedAmount: { type: ['number', 'null'] },
        discount: { type: 'number' },
        notes: { type: ['string', 'null'] },
        terms: { type: 'string' },
        items: { type: 'array' },
      },
      required: ['proposalId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        proposalId: z.string().min(1),
        title: z.string().trim().min(1).max(200).optional(),
        siteAddress: z.string().trim().min(1).max(500).nullable().optional(),
        quotedAmount: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
        discount: z.number().int().min(0).max(1_000_000_000).optional(),
        notes: z.string().trim().min(1).max(2000).nullable().optional(),
        terms: z.string().trim().min(1).max(5000).optional(),
        items: z.array(proposalItemInputSchema).max(50).optional(),
      })
      .strict(),
    execute: async ({ proposalId, ...patch }, ctx) => {
      const updated = await deps.proposals.updateDraft(ctx.actor, proposalId, patch, {
        idempotencyKey: ctx.idempotencyKey,
      });
      return {
        summary: `Updated draft proposal ${updated.number}`,
        data: updated,
        targetRef: { kind: 'PROPOSAL', id: updated.id, label: updated.number },
      };
    },
  });

  registry.register({
    name: 'proposals_send',
    description:
      'Mark a proposal SENT (and optionally dispatch its link on WhatsApp). Always waits for staff approval.',
    section: 'proposals',
    requiredLevel: 'EDIT',
    riskTier: 'WRITE_APPROVAL',
    preview: (args) =>
      `Send proposal ${args.proposalId}${args.viaWhatsapp ? ' via WhatsApp' : ' (generate public link)'}`,
    parameters: {
      type: 'object',
      properties: {
        proposalId: { type: 'string' },
        viaWhatsapp: { type: 'boolean' },
      },
      required: ['proposalId'],
      additionalProperties: false,
    },
    schema: z
      .object({
        proposalId: z.string().min(1),
        viaWhatsapp: z.boolean().default(false),
      })
      .strict(),
    reconcile: async (args, ctx, prior) => {
      const prop = await deps.proposals.getProposal(ctx.actor, args.proposalId);
      const reqId = `ai_${createHash('sha256').update(ctx.idempotencyKey).digest('hex').slice(0, 32)}`;
      if (!args.viaWhatsapp && prop.status === 'SENT') {
        return {
          status: 'SUCCEEDED' as const,
          summary: `Marked proposal ${prop.number} sent`,
          data: prop,
          targetRef: { kind: 'PROPOSAL' as const, id: prop.id, label: prop.number },
        };
      }
      if (args.viaWhatsapp && prop.whatsappSends?.some((w) => w.to && prop.status === 'SENT')) {
        return {
          status: 'SUCCEEDED' as const,
          summary: `Sent proposal ${prop.number} (reconciled)`,
          data: { proposal: prop, requestId: reqId },
          targetRef: { kind: 'PROPOSAL' as const, id: prop.id, label: prop.number },
        };
      }
      return {
        status: 'UNKNOWN' as const,
        summary: prior.summary,
        data: { proposal: prop, reconciled: false },
        targetRef: { kind: 'PROPOSAL' as const, id: prop.id, label: prop.number },
        ...(prior.errorCode ? { errorCode: prior.errorCode } : {}),
        ...(prior.errorMessage ? { errorMessage: prior.errorMessage } : {}),
      };
    },
    execute: async (args, ctx) => {
      const reqId = `ai_${createHash('sha256').update(ctx.idempotencyKey).digest('hex').slice(0, 32)}`;
      if (args.viaWhatsapp) {
        const res = await deps.proposals.sendProposalWhatsapp(ctx.actor, args.proposalId, {
          requestId: reqId,
        });
        return {
          summary: `Sent proposal ${res.proposal.number} (${res.delivery})`,
          data: res,
          targetRef: { kind: 'PROPOSAL', id: res.proposal.id, label: res.proposal.number },
        };
      }
      const res = await deps.proposals.sendProposal(ctx.actor, args.proposalId, {
        idempotencyKey: ctx.idempotencyKey,
      });
      return {
        summary: `Marked proposal ${res.proposal.number} sent`,
        data: res,
        targetRef: { kind: 'PROPOSAL', id: res.proposal.id, label: res.proposal.number },
      };
    },
  });
}
