import { describe, expect, it } from 'vitest';
import type { CustomerDto, LeadDto } from '@vastu/contracts';
import type { CustomersPublicContract } from '@/modules/customers/customers.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { AiActor } from '../../domain/assistant.entities.js';
import { ToolRegistry } from '../services/toolRegistry.js';
import { FakeAssistantRepository } from '../testing/fakes.js';
import { registerLeadsAndCustomersTools } from './leads-customers.tools.js';

const SALES_A: AiActor = { id: 'u_sales_a', role: 'SALES', isLead: false };
const SALES_LEAD: AiActor = { id: 'u_sales_lead', role: 'SALES', isLead: true };
const HR_USER: AiActor = { id: 'u_hr', role: 'HR', isLead: false };

function makeLeadDto(over: Partial<LeadDto> = {}): LeadDto {
  return {
    id: 'lead_1',
    name: 'Anita Sharma',
    phone: '+919876543210',
    altPhone: null,
    otherPhones: [],
    email: null,
    city: 'Siliguri',
    notes: 'Interested in L-shape modular kitchen',
    productsOfInterest: ['MODULAR_KITCHEN'],
    source: 'WHATSAPP' as never,
    status: 'NEW',
    statusChangedAt: '2026-12-04T08:00:00.000Z',
    isStuck: false,
    assignedTo: { id: SALES_A.id, name: 'Sales A' },
    lostReason: null,
    customerId: null,
    lastContactedAt: null,
    nextFollowUpAt: null,
    nextAction: null,
    estimators: [],
    team: [],
    teamLeadsCannotAssign: [],
    priority: null,
    address: null,
    contactName: null,
    country: 'IN',
    measurementAt: null,
    estimateAt: null,
    createdAt: '2026-12-04T08:00:00.000Z',
    ...over,
  };
}

describe('Leads & Customers tools', () => {
  it('enforces OWN vs isLead scope, runs standard updates immediately, and queues LOST status for approval', async () => {
    const repo = new FakeAssistantRepository();
    const registry = new ToolRegistry(repo);

    const store = new Map<string, LeadDto>([
      ['lead_1', makeLeadDto({ id: 'lead_1', assignedTo: { id: SALES_A.id, name: 'Sales A' } })],
      [
        'lead_2',
        makeLeadDto({
          id: 'lead_2',
          name: 'Other Lead',
          assignedTo: { id: 'u_sales_b', name: 'Sales B' },
        }),
      ],
    ]);

    const fakeLeads = {
      searchLeads: async (actor, q) => {
        const all = [...store.values()].filter(
          (l) => actor.role === 'ADMIN' || actor.isLead || l.assignedTo?.id === actor.id,
        );
        const filtered = q.search
          ? all.filter((l) => l.name.toLowerCase().includes(q.search!.toLowerCase()))
          : all;
        return { items: filtered, total: filtered.length };
      },
      getLead: async (actor, id) => {
        const hit = store.get(id);
        if (!hit || (actor.role !== 'ADMIN' && !actor.isLead && hit.assignedTo?.id !== actor.id)) {
          throw AppError.notFound('Lead not found.');
        }
        return hit;
      },
      getLeadTimeline: async () => [],
      updateLead: async (actor, id, body) => {
        const hit = await fakeLeads.getLead!(actor, id);
        const updated: LeadDto = {
          ...hit,
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
          ...(body.nextAction !== undefined ? { nextAction: body.nextAction } : {}),
        };
        store.set(id, updated);
        return updated;
      },
      changeLeadStatus: async (actor, id, body) => {
        const hit = await fakeLeads.getLead!(actor, id);
        const updated: LeadDto = {
          ...hit,
          status: body.status,
          lostReason: body.lostReason ?? null,
        };
        store.set(id, updated);
        return updated;
      },
    } as Partial<LeadsPublicContract> as LeadsPublicContract;

    const fakeCustomers: CustomersPublicContract = {
      listCustomers: async () => ({ items: [], total: 0 }),
      getCustomer: async () => {
        throw AppError.notFound();
      },
      addCustomer: async (_actor, body): Promise<CustomerDto> => ({
        id: 'cust_1',
        name: body.name,
        phone: body.phone,
        city: body.city ?? null,
        contactName: null,
        country: 'IN',
        address: null,
        leadId: 'lead_new',
        productTypes: [],
        leadStatus: 'NEW',
        owner: null,
        projects: [],
        projectsCount: 0,
        activeProjects: 0,
        startedAgain: false,
        lastActivityAt: '2026-12-04T08:00:00.000Z',
        createdAt: '2026-12-04T08:00:00.000Z',
        flags: ['NO_PROJECT'],
        valid: true,
      }),
      startNewProject: async () => {
        throw AppError.notFound();
      },
    };

    registerLeadsAndCustomersTools(registry, { leads: fakeLeads, customers: fakeCustomers });

    // HR has leads=NONE & customers=NONE -> 0 tools exposed
    expect(registry.listToolsForActor(HR_USER)).toHaveLength(0);

    // SALES_A updates own lead_1 -> SUCCEEDED immediately
    const okOwn = await registry.executeCall(
      {
        actor: SALES_A,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      {
        id: 'tc1',
        name: 'leads_update',
        rawArguments: JSON.stringify({ leadId: 'lead_1', nextAction: 'Send revised quote' }),
      },
    );
    expect(okOwn.action.status).toBe('SUCCEEDED');
    expect(store.get('lead_1')?.nextAction).toBe('Send revised quote');

    // SALES_A tries to update SALES_B's lead_2 -> FAILED with NOT_FOUND
    const deniedOther = await registry.executeCall(
      {
        actor: SALES_A,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'r1:0:1',
      },
      {
        id: 'tc2',
        name: 'leads_update',
        rawArguments: JSON.stringify({ leadId: 'lead_2', nextAction: 'Hijack' }),
      },
    );
    expect(deniedOther.action.status).toBe('FAILED');
    expect(deniedOther.action.errorCode).toBe('NOT_FOUND');

    // SALES_LEAD (isLead=true) CAN update lead_2
    const okTeamLead = await registry.executeCall(
      {
        actor: SALES_LEAD,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 2,
        idempotencyKey: 'r1:0:2',
      },
      {
        id: 'tc3',
        name: 'leads_update',
        rawArguments: JSON.stringify({ leadId: 'lead_2', nextAction: 'Follow up by lead' }),
      },
    );
    expect(okTeamLead.action.status).toBe('SUCCEEDED');

    // Progressing status to FOLLOW_UP is WRITE_STANDARD (immediate)
    const followUp = await registry.executeCall(
      {
        actor: SALES_A,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 0,
        idempotencyKey: 'r1:1:0',
      },
      {
        id: 'tc4',
        name: 'leads_change_status',
        rawArguments: JSON.stringify({ leadId: 'lead_1', status: 'FOLLOW_UP' }),
      },
    );
    expect(followUp.action.status).toBe('SUCCEEDED');
    expect(store.get('lead_1')?.status).toBe('FOLLOW_UP');

    // Marking status LOST queues WRITE_APPROVAL instead of mutating immediately
    const markLost = await registry.executeCall(
      {
        actor: SALES_A,
        runId: 'r1',
        conversationId: 'c1',
        step: 1,
        callIndex: 1,
        idempotencyKey: 'r1:1:1',
      },
      {
        id: 'tc5',
        name: 'leads_change_status',
        rawArguments: JSON.stringify({
          leadId: 'lead_1',
          status: 'LOST',
          lostReason: 'Went with local carpenter',
        }),
      },
    );
    expect(markLost.action.status).toBe('PENDING_APPROVAL');
    expect(markLost.pendingApproval).toBeDefined();
    expect(store.get('lead_1')?.status).toBe('FOLLOW_UP');

    // Creating a customer runs immediately for SALES_A
    const createdCustomer = await registry.executeCall(
      {
        actor: SALES_A,
        runId: 'r1',
        conversationId: 'c1',
        step: 2,
        callIndex: 0,
        idempotencyKey: 'r1:2:0',
      },
      {
        id: 'tc6',
        name: 'customers_create',
        rawArguments: JSON.stringify({ name: 'Rohan Das', phone: '9832012345', city: 'Gangtok' }),
      },
    );
    expect(createdCustomer.action.status).toBe('SUCCEEDED');
  });
});
