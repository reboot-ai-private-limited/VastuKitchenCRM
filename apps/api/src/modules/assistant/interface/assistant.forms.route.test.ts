import type { AddressInfo } from 'node:net';
import express from 'express';
import { describe, expect, it } from 'vitest';
import type {
  AssistantFormSubmitResultDto,
  AssistantSseEventDto,
  ComplaintDto,
  CustomerDto,
  LeadDto,
  ProjectDto,
  SettingKey,
  SettingValue,
  StockItemDto,
  TodoDto,
  TodoListDto,
  UserDto,
} from '@vastu/contracts';
import type { ComplaintsPublicContract } from '@/modules/complaints/complaints.public.js';
import type { CustomersPublicContract } from '@/modules/customers/customers.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { StocksPublicContract } from '@/modules/stocks/stocks.public.js';
import type { TodosPublicContract } from '@/modules/todos/todos.public.js';
import { errorHandler } from '@/shared/http/error-handler.js';
import { signAccessToken } from '@/shared/http/jwt.util.js';
import {
  CreateConversationUseCase,
  GetConversationUseCase,
} from '../application/conversations.usecases.js';
import {
  CancelAssistantFormUseCase,
  SubmitAssistantFormUseCase,
} from '../application/forms.usecases.js';
import { RunAssistantTurnUseCase } from '../application/orchestrator.usecase.js';
import { ToolRegistry } from '../application/services/toolRegistry.js';
import { FakeAssistantRepository, ScriptedLlmAdapter } from '../application/testing/fakes.js';
import { registerFormTools } from '../application/tools/forms.tools.js';
import { GetAssistantStatusUseCase } from '../application/usecases/getAssistantStatus.usecase.js';
import type { AiActor } from '../domain/assistant.entities.js';
import {
  makeCancelAssistantFormController,
  makeGetAssistantStatusController,
  makeSubmitAssistantFormController,
} from './assistant.controller.js';
import { buildAssistantRouter } from './assistant.route.js';

const ADMIN: AiActor = { id: '507f1f77bcf86cd799439011', role: 'ADMIN', isLead: true };

class FakeSettings implements SettingsPublicContract {
  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    if (key === 'ai.enabled') return true as SettingValue<K>;
    return false as SettingValue<K>;
  }
}

function makeDeps(repo: FakeAssistantRepository) {
  let leadSeq = 1;
  let projSeq = 1;
  let compSeq = 1;

  const sampleLead: LeadDto = {
    id: 'lead_1',
    name: 'Anita Sharma',
    phone: '9876543210',
    altPhone: null,
    otherPhones: [],
    email: null,
    city: 'Siliguri',
    notes: null,
    productsOfInterest: ['MODULAR_KITCHEN'],
    source: 'INSTAGRAM',
    status: 'NEW',
    statusChangedAt: '2026-12-04T09:00:00.000Z',
    isStuck: false,
    assignedTo: null,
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
    createdAt: '2026-12-04T09:00:00.000Z',
  };

  const sampleProject: ProjectDto = {
    id: 'proj_1',
    name: "Sharma's Kitchen",
    customer: { id: 'cust_1', name: 'Anita Sharma', phone: '9876543210' },
    leadId: 'lead_1',
    siteAddress: 'Sevoke Road',
    value: 550000,
    stage: 'DESIGN',
    step: 'DESIGN',
    stepLate: false,
    designStage: 'IN_DESIGN',
    designer: null,
    members: [],
    myAccess: 'ADMIN',
    createdAt: '2026-12-04T09:00:00.000Z',
    closedAt: null,
  };

  const leads = {
    searchLeads: async () => ({
      items: [sampleLead],
      page: 1,
      pageSize: 25,
      total: 1,
      totalPages: 1,
    }),
    createLead: async (_actor, body) => ({
      ...sampleLead,
      id: `lead_new_${leadSeq++}`,
      name: body.name,
      phone: body.phone,
      altPhone: body.altPhone ?? null,
      otherPhones: [],
      email: body.email ?? null,
      city: body.city ?? null,
      notes: body.notes ?? null,
      productsOfInterest: body.productsOfInterest ?? [],
      source: body.source,
    }),
  } as Partial<LeadsPublicContract> as LeadsPublicContract;

  const projects = {
    listProjects: async () => ({
      items: [sampleProject],
      page: 1,
      pageSize: 40,
      total: 1,
      totalPages: 1,
    }),
    createProject: async (_actor, body) => ({
      ...sampleProject,
      id: `proj_new_${projSeq++}`,
      name: body.name,
      siteAddress: body.siteAddress ?? null,
      value: body.value ?? null,
    }),
  } as Partial<ProjectsPublicContract> as ProjectsPublicContract;

  const complaints = {
    raiseComplaint: async (_actor, body) =>
      ({
        id: `comp_new_${compSeq++}`,
        projectId: body.projectId,
        projectName: "Sharma's Kitchen",
        customer: { id: 'cust_1', name: 'Anita Sharma' },
        description: body.description,
        images: [],
        status: 'OPEN',
        raisedBy: { id: ADMIN.id, name: 'Admin' },
        assignedTo: null,
        resolutionNote: null,
        resolutionImages: [],
        createdAt: '2026-12-04T09:00:00.000Z',
        assignedAt: null,
        resolvedAt: null,
        closedAt: null,
        reopenCount: 0,
        history: [],
        comments: [],
        can: { assign: true, resolve: true, reopen: false, close: true },
      }) satisfies ComplaintDto,
  } as Partial<ComplaintsPublicContract> as ComplaintsPublicContract;

  const todos = {
    listLists: async () => [] as TodoListDto[],
    createList: async (_a, projectId, body) => ({
      id: 'list_1',
      projectId,
      name: body.name,
      archived: false,
      openCount: 0,
      doneCount: 0,
      createdAt: '2026-12-04T09:00:00.000Z',
    }),
    createTodo: async (_a, listId, body) =>
      ({
        id: 'todo_new_1',
        projectId: 'proj_1',
        listId,
        title: body.title,
        notes: body.notes ?? null,
        images: [],
        assignees: [],
        notifyOnDone: [],
        dueOn: body.dueOn ?? null,
        isOverdue: false,
        completed: null,
        createdBy: { id: ADMIN.id, name: 'Admin' },
        commentCount: 0,
        files: [],
        system: null,
        siteRequirement: false,
        extraTeam: null,
        charge: null,
        canDelete: true,
        createdAt: '2026-12-04T09:00:00.000Z',
      }) satisfies TodoDto,
  } as Partial<TodosPublicContract> as TodosPublicContract;

  const customers = {
    listCustomers: async () => ({ items: [], total: 0 }),
    addCustomer: async (_a, body) =>
      ({
        id: 'cust_new_1',
        name: body.name,
        phone: body.phone,
        city: body.city ?? null,
        contactName: null,
        country: 'IN',
        address: null,
        leadId: 'lead_cust_1',
        productTypes: [],
        leadStatus: 'WON',
        owner: null,
        projects: [],
        projectsCount: 0,
        activeProjects: 0,
        startedAgain: false,
        lastActivityAt: '2026-12-04T09:00:00.000Z',
        createdAt: '2026-12-04T09:00:00.000Z',
        flags: ['NO_PROJECT'],
        valid: true,
      }) satisfies CustomerDto,
  } as Partial<CustomersPublicContract> as CustomersPublicContract;

  const stocks = {
    createItem: async (_a, body) =>
      ({
        id: 'stock_new_1',
        name: body.name,
        category: body.category ?? null,
        unit: body.unit,
        rate: body.rate ?? null,
        quantity: body.openingQuantity ?? 0,
        minLevel: body.minLevel ?? 0,
        level: 'OK',
        archived: false,
        updatedAt: '2026-12-04T09:00:00.000Z',
      }) satisfies StockItemDto,
  } as Partial<StocksPublicContract> as StocksPublicContract;

  const identity = {
    listStaffUsers: async () => ({
      items: [
        {
          id: ADMIN.id,
          name: 'Sourov Roy',
          phone: '7044076603',
          role: 'ADMIN',
          isLead: true,
          designation: 'Director',
          attendanceType: 'GPS',
          employmentType: 'SALARIED',
          payBasis: null,
          weeklyOff: null,
          active: true,
          onboarding: null,
          canLogin: true,
          createdAt: '2026-12-04T09:00:00.000Z',
        } satisfies UserDto,
      ],
      page: 1,
      pageSize: 50,
      total: 1,
      totalPages: 1,
    }),
    createOnboardingDraft: async (_a, body) =>
      ({
        id: 'emp_draft_1',
        name: body.name,
        phone: body.phone,
        role: 'SALES',
        isLead: false,
        designation: null,
        attendanceType: null,
        employmentType: 'SALARIED',
        payBasis: null,
        weeklyOff: null,
        active: false,
        onboarding: 'DRAFT',
        canLogin: false,
        createdAt: '2026-12-04T09:00:00.000Z',
      }) satisfies UserDto,
  } as Partial<IdentityPublicContract> as IdentityPublicContract;

  return { repo, leads, projects, complaints, todos, customers, stocks, identity };
}

describe('Vaastu Agent interactive creation forms (all 7 flows + HTTP submit/cancel)', () => {
  it('opens pre-filled lead form on UI channel, hides agent_open_form on WhatsApp channel, and persists submitted entity + citation', async () => {
    const repo = new FakeAssistantRepository();
    const deps = makeDeps(repo);
    const registry = new ToolRegistry(repo);
    registerFormTools(registry, {
      leads: deps.leads,
      customers: deps.customers,
      projects: deps.projects,
      identity: deps.identity,
    });

    expect(registry.listToolsForActor(ADMIN, { channel: 'ui' }).map((t) => t.name)).toContain(
      'agent_open_form',
    );
    expect(
      registry.listToolsForActor(ADMIN, { channel: 'whatsapp' }).map((t) => t.name),
    ).not.toContain('agent_open_form');

    const createConv = new CreateConversationUseCase(repo);
    const getConv = new GetConversationUseCase(repo);
    const conv = await createConv.execute(ADMIN, {});

    const llm = new ScriptedLlmAdapter([
      {
        content: null,
        toolCalls: [
          {
            id: 'call_form_1',
            name: 'agent_open_form',
            rawArguments: JSON.stringify({
              kind: 'CREATE_LEAD',
              initialValues: {
                name: 'Rahul Verma',
                phone: '+91 98300 11223',
                source: 'insta',
                productsOfInterest: ['MODULAR_KITCHEN', 'WARDROBE'],
              },
            }),
          },
        ],
        usage: { promptTokens: 80, completionTokens: 25 },
      },
      {
        content: JSON.stringify({
          answer: 'Review and submit the form below to add Rahul Verma as a lead.',
          citations: [],
          needsClarification: false,
        }),
        toolCalls: [],
        usage: { promptTokens: 90, completionTokens: 20 },
      },
    ]);

    const events: AssistantSseEventDto[] = [];
    const runner = new RunAssistantTurnUseCase(repo, llm, registry, new FakeSettings());
    const turn = await runner.execute({
      actor: ADMIN,
      conversationId: conv.id,
      content: 'Add lead Rahul Verma +91 98300 11223 from insta for modular kitchen and wardrobe',
      emit: (ev) => events.push(ev),
    });

    expect(events.some((e) => e.type === 'form_request')).toBe(true);
    expect(turn.response.formRequests).toHaveLength(1);
    const form = turn.response.formRequests![0]!;
    expect(form.kind).toBe('CREATE_LEAD');
    expect(form.status).toBe('OPEN');
    expect(form.initialValues).toEqual({
      name: 'Rahul Verma',
      phone: '9830011223',
      source: 'INSTAGRAM',
      productsOfInterest: ['MODULAR_KITCHEN', 'WARDROBE'],
    });

    const submitForm = new SubmitAssistantFormUseCase(deps);
    const cancelForm = new CancelAssistantFormUseCase(repo);
    const app = express();
    app.use(express.json());
    app.use(
      '/api/assistant',
      buildAssistantRouter({
        status: makeGetAssistantStatusController(
          new GetAssistantStatusUseCase(
            new FakeSettings(),
            {
              isConfigured: () => true,
              complete: async () => {
                throw new Error('unused');
              },
            },
            () => true,
          ),
        ),
        submitForm: makeSubmitAssistantFormController(submitForm),
        cancelForm: makeCancelAssistantFormController(cancelForm),
      }),
    );
    app.use(errorHandler);

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const token = signAccessToken(ADMIN.id, 'ADMIN', true);

    try {
      const badRes = await fetch(
        `${base}/api/assistant/messages/${turn.messageId}/forms/${form.id}/submit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            values: { name: 'Rahul Verma', phone: '123', source: 'INSTAGRAM' },
          }),
        },
      );
      expect(badRes.status).toBe(400);

      const okRes = await fetch(
        `${base}/api/assistant/messages/${turn.messageId}/forms/${form.id}/submit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            values: {
              name: 'Rahul Verma',
              phone: '9830011223',
              source: 'INSTAGRAM',
              city: 'Kolkata',
              productsOfInterest: ['MODULAR_KITCHEN', 'WARDROBE'],
            },
          }),
        },
      );
      expect(okRes.status).toBe(200);
      const body = (await okRes.json()) as { data: AssistantFormSubmitResultDto };
      expect(body.data.form.status).toBe('SUBMITTED');
      expect(body.data.form.submittedRef).toEqual({
        kind: 'LEAD',
        id: 'lead_new_1',
        label: 'Rahul Verma',
      });
      expect(body.data.action?.status).toBe('SUCCEEDED');

      const detail = await getConv.execute(ADMIN, conv.id);
      const savedMsg = detail.messages.find((m) => m.id === turn.messageId)!;
      expect(savedMsg.formRequests?.[0]?.status).toBe('SUBMITTED');
      expect(savedMsg.citations).toContainEqual({
        kind: 'LEAD',
        id: 'lead_new_1',
        label: 'Rahul Verma',
      });
      expect(savedMsg.actionsTaken.some((a) => a.toolName === 'leads_create')).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      );
    }
  });

  it('executes project, complaint, to-do, customer, stock item, and staff draft form submissions and supports cancel', async () => {
    const repo = new FakeAssistantRepository();
    const deps = makeDeps(repo);
    const registry = new ToolRegistry(repo);
    registerFormTools(registry, {
      leads: deps.leads,
      customers: deps.customers,
      projects: deps.projects,
      identity: deps.identity,
    });
    const submitForm = new SubmitAssistantFormUseCase(deps);
    const cancelForm = new CancelAssistantFormUseCase(repo);

    const conv = await repo.createConversation({ userId: ADMIN.id, title: 'All forms' });
    const run = await repo.createRun({
      conversationId: conv.id,
      userId: ADMIN.id,
      userRole: ADMIN.role,
    });

    const kinds = [
      'CREATE_PROJECT',
      'RAISE_COMPLAINT',
      'CREATE_TODO',
      'CREATE_CUSTOMER',
      'CREATE_STOCK_ITEM',
      'CREATE_STAFF_DRAFT',
    ] as const;

    const formRequests = [];
    for (const [idx, kind] of kinds.entries()) {
      const out = await registry.executeCall(
        {
          actor: ADMIN,
          runId: run.id,
          conversationId: conv.id,
          step: 0,
          callIndex: idx,
          idempotencyKey: `${run.id}:0:${idx}`,
          channel: 'ui',
        },
        {
          id: `tc_${idx}`,
          name: 'agent_open_form',
          rawArguments: JSON.stringify({ kind, search: 'Sharma' }),
        },
      );
      expect(out.action.status).toBe('SUCCEEDED');
      expect(out.formRequest).toBeDefined();
      formRequests.push(out.formRequest!);
    }

    expect(formRequests[0]?.options?.leads).toHaveLength(1);
    expect(formRequests[0]?.initialValues['leadId']).toBe('lead_1');
    expect(formRequests[1]?.initialValues['projectId']).toBe('proj_1');

    const msg = await repo.appendMessage({
      conversationId: conv.id,
      runId: run.id,
      role: 'assistant',
      content: 'Forms ready.',
      citations: [],
      actionsTaken: [],
      partialFailures: [],
      pendingApprovalIds: [],
      formRequests,
    });

    const pRes = await submitForm.execute(ADMIN, msg.id, formRequests[0]!.id, {
      leadId: 'lead_1',
      name: "Sharma's Modular Kitchen",
      siteAddress: 'Sevoke Road',
      value: 550000,
    });
    expect(pRes.form.submittedRef?.kind).toBe('PROJECT');

    const cRes = await submitForm.execute(ADMIN, msg.id, formRequests[1]!.id, {
      projectId: 'proj_1',
      description: 'Soft-close drawer runner misaligned',
    });
    expect(cRes.form.submittedRef?.kind).toBe('COMPLAINT');

    const tRes = await submitForm.execute(ADMIN, msg.id, formRequests[2]!.id, {
      projectId: 'proj_1',
      title: 'Inspect drawer runner on site',
      dueOn: '2026-12-10',
      assigneeIds: [ADMIN.id],
    });
    expect(tRes.form.submittedRef?.kind).toBe('TODO');

    const cuRes = await submitForm.execute(ADMIN, msg.id, formRequests[3]!.id, {
      name: 'Priya Roy',
      phone: '9831122334',
      city: 'Siliguri',
    });
    expect(cuRes.form.submittedRef?.kind).toBe('CUSTOMER');

    const sRes = await submitForm.execute(ADMIN, msg.id, formRequests[4]!.id, {
      name: 'Hettich Soft-Close Hinge',
      unit: 'pcs',
      category: 'Hardware',
      openingQuantity: 40,
      minLevel: 10,
    });
    expect(sRes.form.submittedRef?.kind).toBe('STOCK');

    const cancelled = await cancelForm.execute(ADMIN, msg.id, formRequests[5]!.id);
    expect(cancelled.form.status).toBe('CANCELLED');
    await expect(
      submitForm.execute(ADMIN, msg.id, formRequests[5]!.id, {
        name: 'New Joiner',
        phone: '9830099887',
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
