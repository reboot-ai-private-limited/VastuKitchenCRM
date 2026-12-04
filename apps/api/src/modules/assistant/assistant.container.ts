import { env } from '@/config/env.js';
import type { AccessPublicContract } from '@/modules/access/access.public.js';
import type { ComplaintsPublicContract } from '@/modules/complaints/complaints.public.js';
import type { CustomersPublicContract } from '@/modules/customers/customers.public.js';
import type { DashboardPublicContract } from '@/modules/dashboard/dashboard.public.js';
import type { DocsPublicContract } from '@/modules/docs/docs.public.js';
import type { HrPublicContract } from '@/modules/hr/hr.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { OperationsPublicContract } from '@/modules/operations/operations.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { ProposalsPublicContract } from '@/modules/proposals/proposals.public.js';
import type { RemindersPublicContract } from '@/modules/reminders/reminders.public.js';
import type { SettingsAdminPublicContract } from '@/modules/settings/settings.public.js';
import type { StocksPublicContract } from '@/modules/stocks/stocks.public.js';
import type { TodosPublicContract } from '@/modules/todos/todos.public.js';
import type { WhatsappContract } from '@/modules/whatsapp/whatsapp.public.js';
import { can, hidesMoney } from '@/shared/access/permissions.js';
import type { AssistantPublicContract } from './assistant.public.js';
import {
  ConfirmPendingApprovalUseCase,
  RejectPendingApprovalUseCase,
} from './application/approvals.usecases.js';
import {
  CreateConversationUseCase,
  DeleteConversationUseCase,
  GetConversationUseCase,
  ListConversationsUseCase,
  SubmitMessageFeedbackUseCase,
} from './application/conversations.usecases.js';
import { RunAssistantTurnUseCase } from './application/orchestrator.usecase.js';
import { KnowledgeIndexerService } from './application/rag/indexer.service.js';
import { registerSearchKnowledgeTool } from './application/rag/searchKnowledge.tool.js';
import { DailyTokenBudgetGuard } from './application/services/budgetGuard.js';
import { ToolRegistry } from './application/services/toolRegistry.js';
import { registerAdminTools } from './application/tools/admin.tools.js';
import { registerComplaintsTools } from './application/tools/complaints.tools.js';
import { registerHrAndStocksTools } from './application/tools/hr-stocks.tools.js';
import { registerLeadsAndCustomersTools } from './application/tools/leads-customers.tools.js';
import { registerProjectsAndOpsTools } from './application/tools/projects-ops.tools.js';
import { registerProposalsTools } from './application/tools/proposals.tools.js';
import { registerReportingTools } from './application/tools/reporting.tools.js';
import { registerTodosAndDocsTools } from './application/tools/todos-docs.tools.js';
import { registerWhatsappTools } from './application/tools/whatsapp.tools.js';
import { GetAssistantStatusUseCase } from './application/usecases/getAssistantStatus.usecase.js';
import { HandleWhatsappAdminPromptUseCase } from './application/whatsappCommand.usecase.js';
import {
  KNOWLEDGE_SOURCE_TYPES,
  SECTION_FOR_KNOWLEDGE_SOURCE,
  type KnowledgeBackfillSourcePort,
} from './domain/rag.types.js';
import type { EmbeddingPort, LlmPort } from './domain/llm.port.js';
import { MongoAssistantAdapter } from './infrastructure/mongoAssistant.adapter.js';
import { MongoKnowledgeAdapter } from './infrastructure/mongoKnowledge.adapter.js';
import {
  DisabledEmbeddingAdapter,
  DisabledLlmAdapter,
  OpenAiEmbeddingAdapter,
  OpenAiLlmAdapter,
} from './infrastructure/openaiLlm.adapter.js';
import {
  makeConfirmApprovalController,
  makeCreateConversationController,
  makeDeleteConversationController,
  makeGetAssistantStatusController,
  makeGetConversationController,
  makeListConversationsController,
  makeReindexController,
  makeRejectApprovalController,
  makeSubmitMessageFeedbackController,
} from './interface/assistant.controller.js';
import { buildAssistantRouter } from './interface/assistant.route.js';
import { makeStreamAssistantMessageController } from './interface/assistant.sse.controller.js';

export interface AssistantContainerDeps {
  settings: SettingsAdminPublicContract;
  identity: IdentityPublicContract;
  access: AccessPublicContract;
  projects: ProjectsPublicContract;
  operations: OperationsPublicContract;
  todos: TodosPublicContract;
  docs: DocsPublicContract;
  complaints: ComplaintsPublicContract;
  hr: HrPublicContract;
  stocks: StocksPublicContract;
  reminders: RemindersPublicContract;
  leads: LeadsPublicContract;
  customers: CustomersPublicContract;
  proposals: ProposalsPublicContract;
  whatsapp: WhatsappContract;
  dashboard: DashboardPublicContract;
  backfillSource?: KnowledgeBackfillSourcePort;
}

export function buildAssistantContainer(deps: AssistantContainerDeps) {
  const repo = new MongoAssistantAdapter();
  const knowledgeRepo = new MongoKnowledgeAdapter();
  const registry = new ToolRegistry(repo);

  const llm: LlmPort = env.OPENAI_API_KEY
    ? new OpenAiLlmAdapter({
        apiKey: env.OPENAI_API_KEY,
        baseUrl: env.OPENAI_BASE_URL,
        model: env.OPENAI_CHAT_MODEL,
      })
    : new DisabledLlmAdapter();

  const embeddings: EmbeddingPort = env.OPENAI_API_KEY
    ? new OpenAiEmbeddingAdapter({
        apiKey: env.OPENAI_API_KEY,
        baseUrl: env.OPENAI_BASE_URL,
        model: env.OPENAI_EMBEDDING_MODEL,
      })
    : new DisabledEmbeddingAdapter();

  const indexer = new KnowledgeIndexerService(knowledgeRepo, embeddings);

  registerSearchKnowledgeTool(registry, {
    knowledgeRepo,
    embeddings,
    resolveAcl: async (actor) => {
      if (actor.role === 'ADMIN') {
        return {
          actorId: actor.id,
          role: actor.role,
          allowMoney: true,
          allowedSourceTypes: [...KNOWLEDGE_SOURCE_TYPES],
          accessibleProjectIds: 'ALL',
          accessibleLeadIds: 'ALL',
          accessibleComplaintIds: 'ALL',
          accessibleWhatsappConversationIds: 'ALL',
        };
      }
      const allowedSourceTypes = KNOWLEDGE_SOURCE_TYPES.filter((st) =>
        can(actor.role, SECTION_FOR_KNOWLEDGE_SOURCE[st], 'VIEW'),
      );
      const needsProjects =
        can(actor.role, 'projects', 'VIEW') || can(actor.role, 'todos', 'VIEW');
      const needsLeads =
        can(actor.role, 'leads', 'VIEW') || can(actor.role, 'proposals', 'VIEW');
      const needsComplaints = can(actor.role, 'complaints', 'VIEW');
      const needsWhatsapp = can(actor.role, 'whatsapp', 'VIEW');

      const [projectIds, leadIds, complaintIds, whatsappConversationIds] = await Promise.all([
        needsProjects ? deps.projects.listAccessibleIds(actor) : Promise.resolve([] as string[]),
        needsLeads ? deps.leads.listAccessibleIds(actor) : Promise.resolve([] as string[]),
        needsComplaints
          ? deps.complaints.listAccessibleIds(actor)
          : Promise.resolve([] as string[]),
        needsWhatsapp
          ? deps.whatsapp.listAccessibleConversationIds(actor)
          : Promise.resolve([] as string[]),
      ]);
      return {
        actorId: actor.id,
        role: actor.role,
        allowMoney: !hidesMoney(actor.role),
        allowedSourceTypes,
        accessibleProjectIds: projectIds,
        accessibleLeadIds: leadIds,
        accessibleComplaintIds: complaintIds,
        accessibleWhatsappConversationIds: whatsappConversationIds,
      };
    },
  });

  registerReportingTools(registry, { dashboard: deps.dashboard });
  registerLeadsAndCustomersTools(registry, {
    leads: deps.leads,
    customers: deps.customers,
  });
  registerProposalsTools(registry, { proposals: deps.proposals });
  registerWhatsappTools(registry, { whatsapp: deps.whatsapp, settings: deps.settings });
  registerProjectsAndOpsTools(registry, {
    projects: deps.projects,
    operations: deps.operations,
  });
  registerTodosAndDocsTools(registry, {
    todos: deps.todos,
    docs: deps.docs,
    reminders: deps.reminders,
  });
  registerComplaintsTools(registry, { complaints: deps.complaints });
  registerHrAndStocksTools(registry, { hr: deps.hr, stocks: deps.stocks });
  registerAdminTools(registry, {
    identity: deps.identity,
    access: deps.access,
    settings: deps.settings,
  });

  const isPilotAdminOnly = () => env.AI_PILOT_ADMIN_ONLY;
  const getStatus = new GetAssistantStatusUseCase(deps.settings, llm, isPilotAdminOnly);
  const createConversation = new CreateConversationUseCase(repo);
  const listConversations = new ListConversationsUseCase(repo);
  const getConversation = new GetConversationUseCase(repo);
  const deleteConversation = new DeleteConversationUseCase(repo);
  const submitFeedback = new SubmitMessageFeedbackUseCase(repo);
  const confirmApproval = new ConfirmPendingApprovalUseCase(repo, registry);
  const rejectApproval = new RejectPendingApprovalUseCase(repo);
  const budgetGuard = new DailyTokenBudgetGuard(repo, () => env.AI_DAILY_TOKEN_BUDGET);
  const runTurn = new RunAssistantTurnUseCase(repo, llm, registry, deps.settings, budgetGuard);
  const handleWhatsappAdminPrompt = new HandleWhatsappAdminPromptUseCase({
    repo,
    identity: deps.identity,
    whatsapp: deps.whatsapp,
    runTurn,
    confirmApproval,
    rejectApproval,
  });

  const runReindex = async () => {
    if (!deps.backfillSource) {
      return { indexed: 0, skippedUnchanged: 0, pruned: 0, failed: 0, failures: [] };
    }
    return indexer.reindexAll(deps.backfillSource);
  };

  const contract: AssistantPublicContract = {};

  return {
    contract,
    llm,
    embeddings,
    registry,
    indexer,
    reindexAll: runReindex,
    handleWhatsappAdminPrompt,
    buildRouter: () =>
      buildAssistantRouter({
        status: makeGetAssistantStatusController(getStatus),
        createConversation: makeCreateConversationController(createConversation),
        listConversations: makeListConversationsController(listConversations),
        getConversation: makeGetConversationController(getConversation),
        deleteConversation: makeDeleteConversationController(deleteConversation),
        sendMessage: makeStreamAssistantMessageController(runTurn),
        submitFeedback: makeSubmitMessageFeedbackController(submitFeedback),
        confirmApproval: makeConfirmApprovalController(confirmApproval),
        rejectApproval: makeRejectApprovalController(rejectApproval),
        reindex: makeReindexController(runReindex),
        isPilotAdminOnly,
      }),
  };
}
