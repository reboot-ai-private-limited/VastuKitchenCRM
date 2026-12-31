import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATRIX,
  type PermissionMatrix,
  type ProposalDto,
} from '@vastu/contracts';
import type { ProposalsPublicContract } from '@/modules/proposals/proposals.public.js';
import { useMatrix } from '@/shared/access/permissions.js';
import type { AiActor } from '../../domain/assistant.entities.js';
import { ToolRegistry } from '../services/toolRegistry.js';
import { FakeAssistantRepository } from '../testing/fakes.js';
import { registerProposalsTools } from './proposals.tools.js';

const SALES: AiActor = { id: 'u_sales', role: 'SALES', isLead: false };
const ESTIMATION: AiActor = { id: 'u_estimation', role: 'ESTIMATION', isLead: false };

const SAMPLE_PROPOSAL: ProposalDto = {
  id: 'prop_1',
  number: 'VK-2026-0042',
  kind: 'FILES',
  status: 'DRAFT',
  leadId: 'lead_1',
  customer: { name: 'Anita Sharma', phone: '+919876543210', city: 'Siliguri', siteAddress: null },
  title: 'Modular Kitchen Quote',
  items: [{ title: 'Base Cabinets', description: null, unit: 'nos', quantity: 1, unitPrice: 250000, lineTotal: 250000 }],
  subtotal: 250000,
  discount: 10000,
  gstPercent: 0,
  taxAmount: 0,
  total: 240000,
  quotedAmount: 240000,
  files: [],
  productTypes: [],
  convertedAt: null,
  notes: 'Includes soft-close hardware',
  terms: 'Standard terms',
  templateKey: 'classic',
  template: {} as ProposalDto['template'],
  validUntil: null,
  publicUrl: null,
  sentAt: null,
  firstSeenAt: null,
  lastSeenAt: null,
  seenCount: 0,
  whatsappSends: [],
  createdBy: { id: SALES.id, name: 'Sales' },
  createdAt: '2026-12-04T08:00:00.000Z',
};

describe('Proposals tools', () => {
  it('creates/updates draft proposals immediately, queues sending as WRITE_APPROVAL, and redacts rupee totals when hidesMoney=true', async () => {
    const repo = new FakeAssistantRepository();
    const registry = new ToolRegistry(repo);
    let sentCount = 0;

    const fakeProposals = {
      listProposals: async () => ({ items: [SAMPLE_PROPOSAL], total: 1 }),
      getProposal: async () => SAMPLE_PROPOSAL,
      createDraft: async (_actor, body) => ({
        ...SAMPLE_PROPOSAL,
        leadId: body.leadId,
        title: body.title ?? 'Draft',
        quotedAmount: body.quotedAmount ?? null,
      }),
      updateDraft: async (_actor, _id, body) => ({
        ...SAMPLE_PROPOSAL,
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      }),
      sendProposal: async () => {
        sentCount += 1;
        return {
          proposal: { ...SAMPLE_PROPOSAL, status: 'SENT' as const },
          publicUrl: 'https://crm.example/p/tok',
          whatsappUrl: 'https://wa.me/919876543210',
        };
      },
    } as Partial<ProposalsPublicContract> as ProposalsPublicContract;

    registerProposalsTools(registry, { proposals: fakeProposals });

    // Creating a draft runs immediately for SALES (proposals:EDIT)
    const created = await registry.executeCall(
      {
        actor: SALES,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      {
        id: 'tc1',
        name: 'proposals_create_draft',
        rawArguments: JSON.stringify({
          leadId: 'lead_1',
          kind: 'FILES',
          title: 'Revised Kitchen Proposal',
          quotedAmount: 310000,
        }),
      },
    );
    expect(created.action.status).toBe('SUCCEEDED');

    // Sending a proposal queues WRITE_APPROVAL instead of sending immediately
    const sendCall = await registry.executeCall(
      {
        actor: SALES,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'r1:0:1',
      },
      {
        id: 'tc2',
        name: 'proposals_send',
        rawArguments: JSON.stringify({ proposalId: 'prop_1', viaWhatsapp: true }),
      },
    );
    expect(sendCall.action.status).toBe('PENDING_APPROVAL');
    expect(sentCount).toBe(0);

    // Grant ESTIMATION proposals:VIEW while keeping payments:NONE (hidesMoney=true) -> totals stripped
    const customMatrix: PermissionMatrix = {
      ...DEFAULT_MATRIX,
      DESIGNER: { ...DEFAULT_MATRIX.DESIGNER, proposals: { level: 'VIEW', scope: 'OWN' } },
      MEASUREMENT: { ...DEFAULT_MATRIX.MEASUREMENT, proposals: { level: 'VIEW', scope: 'OWN' } },
      ESTIMATION: { ...DEFAULT_MATRIX.ESTIMATION, proposals: { level: 'VIEW', scope: 'OWN' } },
    };
    useMatrix(customMatrix);
    try {
      for (const role of ['DESIGNER', 'MEASUREMENT'] as const) {
        const tools = registry.listToolsForActor({ id: role, role, isLead: true });
        expect(tools.some((tool) => tool.name === 'proposals_get')).toBe(false);
      }
      const readByEstimator = await registry.executeCall(
        {
          actor: ESTIMATION,
          runId: 'r1',
          conversationId: 'c1',
          step: 1,
          callIndex: 0,
          idempotencyKey: 'r1:1:0',
        },
        {
          id: 'tc3',
          name: 'proposals_get',
          rawArguments: JSON.stringify({ proposalId: 'prop_1' }),
        },
      );
      expect(readByEstimator.action.status).toBe('SUCCEEDED');
      const data = readByEstimator.llmPayload['data'] as Record<string, unknown>;
      expect(data['total']).toBeUndefined();
      expect(data['quotedAmount']).toBeUndefined();
      expect(data['subtotal']).toBeUndefined();
    } finally {
      useMatrix(DEFAULT_MATRIX);
    }
  });
});
