import {
  addCustomerBodySchema,
  createDraftBodySchema,
  createLeadBodySchema,
  createProjectBodySchema,
  createStockItemBodySchema,
  raiseComplaintBodySchema,
  todoDueSchema,
  type AssistantCitationDto,
  type AssistantFormRequestDto,
  type AssistantFormSubmitResultDto,
} from '@vastu/contracts';
import { z } from 'zod';
import type { ComplaintsPublicContract } from '@/modules/complaints/complaints.public.js';
import type { CustomersPublicContract } from '@/modules/customers/customers.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { StocksPublicContract } from '@/modules/stocks/stocks.public.js';
import type { TodosPublicContract } from '@/modules/todos/todos.public.js';
import { can } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { AiActor, AiRunAction } from '../domain/assistant.entities.js';
import type { AssistantRepositoryPort } from '../domain/assistant.repository.port.js';
import { mapActionItem } from './conversations.usecases.js';
import { FORM_SECTION } from './tools/forms.tools.js';

const createTodoFormSchema = z
  .object({
    projectId: z.string().trim().min(1, 'Choose a project'),
    listId: z.string().trim().min(1).optional(),
    listName: z.string().trim().min(1).max(120).optional(),
    title: z.string().trim().min(1, 'Enter a title').max(200),
    notes: z.string().trim().min(1).max(5000).optional(),
    assigneeIds: z.array(z.string().min(1)).max(20).default([]),
    dueOn: todoDueSchema.optional(),
  })
  .strict();

export interface SubmitAssistantFormDeps {
  repo: AssistantRepositoryPort;
  leads: LeadsPublicContract;
  projects: ProjectsPublicContract;
  complaints: ComplaintsPublicContract;
  todos: TodosPublicContract;
  customers: CustomersPublicContract;
  stocks: StocksPublicContract;
  identity: IdentityPublicContract;
}

export class SubmitAssistantFormUseCase {
  constructor(private readonly deps: SubmitAssistantFormDeps) {}

  async execute(
    actor: AiActor,
    messageId: string,
    formId: string,
    values: Record<string, unknown>,
  ): Promise<AssistantFormSubmitResultDto> {
    if (actor.role !== 'ADMIN') {
      throw AppError.forbidden('Vaastu Agent is available to admins only.');
    }

    const msg = await this.deps.repo.findMessageById(messageId);
    if (!msg || msg.role !== 'assistant') {
      throw AppError.notFound('Form message not found.');
    }
    const conv = await this.deps.repo.findConversationForUser(msg.conversationId, actor.id);
    if (!conv) {
      throw AppError.notFound('Form message not found.');
    }

    const forms = msg.formRequests ?? [];
    const idx = forms.findIndex((f) => f.id === formId);
    if (idx < 0) {
      throw AppError.notFound('Form not found.');
    }

    const target = forms[idx]!;
    if (target.status === 'SUBMITTED') {
      return { form: target, action: null };
    }
    if (target.status === 'CANCELLED') {
      throw AppError.conflict('This form was cancelled. Ask Vaastu Agent to open a new one.');
    }

    const section = FORM_SECTION[target.kind];
    if (!can(actor.role, section, 'EDIT')) {
      throw AppError.forbidden(`You do not have permission to create records in ${section}.`);
    }

    const idempotencyKey = `form_submit:${msg.id}:${target.id}`;
    let summary: string;
    let targetRef: AssistantCitationDto;
    let toolName: string;
    let cleanedSubmitted: Record<string, unknown>;

    switch (target.kind) {
      case 'CREATE_LEAD': {
        const parsed = createLeadBodySchema.parse(values);
        const lead = await this.deps.leads.createLead(actor, parsed, { idempotencyKey });
        summary = `Created lead ${lead.name} (${lead.phone})`;
        targetRef = { kind: 'LEAD', id: lead.id, label: lead.name };
        toolName = 'leads_create';
        cleanedSubmitted = parsed as unknown as Record<string, unknown>;
        break;
      }
      case 'CREATE_PROJECT': {
        const parsed = createProjectBodySchema.parse(values);
        const project = await this.deps.projects.createProject(actor, parsed, { idempotencyKey });
        summary = `Created project "${project.name}"`;
        targetRef = { kind: 'PROJECT', id: project.id, label: project.name };
        toolName = 'projects_create';
        cleanedSubmitted = parsed as unknown as Record<string, unknown>;
        break;
      }
      case 'RAISE_COMPLAINT': {
        const parsed = raiseComplaintBodySchema.parse(values);
        const complaint = await this.deps.complaints.raiseComplaint(actor, parsed, {
          idempotencyKey,
        });
        summary = `Raised complaint on "${complaint.projectName}"`;
        targetRef = {
          kind: 'COMPLAINT',
          id: complaint.id,
          label: `${complaint.projectName} · ${complaint.status}`,
        };
        toolName = 'complaints_raise';
        cleanedSubmitted = parsed as unknown as Record<string, unknown>;
        break;
      }
      case 'CREATE_TODO': {
        const parsed = createTodoFormSchema.parse(values);
        let listId = parsed.listId;
        if (!listId) {
          const existing = await this.deps.todos.listLists(actor, parsed.projectId, false);
          const match = parsed.listName
            ? existing.find((l) => l.name.toLowerCase() === parsed.listName!.toLowerCase())
            : existing[0];
          if (match) {
            listId = match.id;
          } else {
            const createdList = await this.deps.todos.createList(actor, parsed.projectId, {
              name: parsed.listName ?? 'Follow-ups',
            });
            listId = createdList.id;
          }
        }
        const todo = await this.deps.todos.createTodo(
          actor,
          listId,
          {
            title: parsed.title,
            ...(parsed.notes ? { notes: parsed.notes } : {}),
            images: [],
            assigneeIds: parsed.assigneeIds,
            notifyOnDoneIds: [],
            ...(parsed.dueOn ? { dueOn: parsed.dueOn } : {}),
          },
          { idempotencyKey },
        );
        summary = `Created to-do "${todo.title}"`;
        targetRef = { kind: 'TODO', id: todo.projectId, subId: todo.id, label: todo.title };
        toolName = 'todos_create';
        cleanedSubmitted = parsed as unknown as Record<string, unknown>;
        break;
      }
      case 'CREATE_CUSTOMER': {
        const parsed = addCustomerBodySchema.parse(values);
        const customer = await this.deps.customers.addCustomer(actor, parsed, { idempotencyKey });
        summary = `Created customer ${customer.name} (${customer.phone})`;
        targetRef = { kind: 'CUSTOMER', id: customer.id, label: customer.name };
        toolName = 'customers_create';
        cleanedSubmitted = parsed as unknown as Record<string, unknown>;
        break;
      }
      case 'CREATE_STOCK_ITEM': {
        const parsed = createStockItemBodySchema.parse(values);
        const item = await this.deps.stocks.createItem(actor, parsed);
        summary = `Created stock item "${item.name}" (${item.quantity} ${item.unit})`;
        targetRef = { kind: 'STOCK', id: item.id, label: item.name };
        toolName = 'stocks_create_item';
        cleanedSubmitted = parsed as unknown as Record<string, unknown>;
        break;
      }
      case 'CREATE_STAFF_DRAFT': {
        const parsed = createDraftBodySchema.parse(values);
        const draft = await this.deps.identity.createOnboardingDraft(actor, parsed);
        summary = `Created onboarding draft for "${draft.name}" (${draft.phone})`;
        targetRef = { kind: 'EMPLOYEE', id: draft.id, label: draft.name };
        toolName = 'admin_onboarding_draft_create';
        cleanedSubmitted = parsed as unknown as Record<string, unknown>;
        break;
      }
    }

    const runAction: AiRunAction = {
      callId: `form_${target.id}`,
      step: 0,
      toolName,
      riskTier: 'WRITE_STANDARD',
      status: 'SUCCEEDED',
      summary,
      targetRef,
      afterSummary: summary,
      idempotencyKey,
    };

    const updatedForm: AssistantFormRequestDto = {
      ...target,
      status: 'SUBMITTED',
      submittedValues: cleanedSubmitted,
      submittedRef: targetRef,
      submittedSummary: summary,
    };

    const nextForms = forms.map((f, i) => (i === idx ? updatedForm : f));
    const nextActions = [...msg.actionsTaken, runAction];
    const hasCitation = msg.citations.some(
      (c) => c.kind === targetRef.kind && c.id === targetRef.id && c.subId === targetRef.subId,
    );
    const nextCitations = hasCitation ? msg.citations : [...msg.citations, targetRef];

    await this.deps.repo.updateMessageForms(msg.id, {
      formRequests: nextForms,
      actionsTaken: nextActions,
      citations: nextCitations,
    });

    if (msg.runId) {
      await this.deps.repo.recordRunAction(msg.runId, runAction);
      await this.deps.repo.appendAuditLog({
        userId: actor.id,
        userRole: actor.role,
        runId: msg.runId,
        conversationId: msg.conversationId,
        query: `[Form Submit] ${target.title}`,
        actions: [runAction],
        retrievedChunkIds: [],
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: 0,
      });
    }

    await this.deps.repo.updateConversation(msg.conversationId, { lastMessageAt: new Date() });

    return {
      form: updatedForm,
      action: mapActionItem(runAction),
    };
  }
}

export class CancelAssistantFormUseCase {
  constructor(private readonly repo: AssistantRepositoryPort) {}

  async execute(
    actor: AiActor,
    messageId: string,
    formId: string,
  ): Promise<AssistantFormSubmitResultDto> {
    if (actor.role !== 'ADMIN') {
      throw AppError.forbidden('Vaastu Agent is available to admins only.');
    }

    const msg = await this.repo.findMessageById(messageId);
    if (!msg || msg.role !== 'assistant') {
      throw AppError.notFound('Form message not found.');
    }
    const conv = await this.repo.findConversationForUser(msg.conversationId, actor.id);
    if (!conv) {
      throw AppError.notFound('Form message not found.');
    }

    const forms = msg.formRequests ?? [];
    const idx = forms.findIndex((f) => f.id === formId);
    if (idx < 0) {
      throw AppError.notFound('Form not found.');
    }

    const target = forms[idx]!;
    if (target.status !== 'OPEN') {
      return { form: target, action: null };
    }

    const cancelled: AssistantFormRequestDto = {
      ...target,
      status: 'CANCELLED',
    };
    const nextForms = forms.map((f, i) => (i === idx ? cancelled : f));
    await this.repo.updateMessageForms(msg.id, { formRequests: nextForms });

    return { form: cancelled, action: null };
  }
}
