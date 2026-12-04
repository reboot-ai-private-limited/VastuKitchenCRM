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
import {
  CancelAssistantFormUseCase,
  SubmitAssistantFormUseCase,
} from './application/forms.usecases.js';
import { RunAssistantTurnUseCase } from './application/orchestrator.usecase.js';
import { KnowledgeIndexerService } from './application/rag/indexer.service.js';
import { registerSearchKnowledgeTool } from './application/rag/searchKnowledge.tool.js';
import { DailyTokenBudgetGuard } from './application/services/budgetGuard.js';
import { ToolRegistry } from './application/services/toolRegistry.js';
import { registerAdminTools } from './application/tools/admin.tools.js';
import { registerComplaintsTools } from './application/tools/complaints.tools.js';
import { registerFormTools } from './application/tools/forms.tools.js';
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
import { AiAuditLogModel, AiMessageModel, AiRunModel } from './infrastructure/assistant.schemas.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { AppError } from '@/shared/errors/AppError.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { MongoKnowledgeAdapter } from './infrastructure/mongoKnowledge.adapter.js';
import {
  DisabledEmbeddingAdapter,
  DisabledLlmAdapter,
  OpenAiEmbeddingAdapter,
  OpenAiLlmAdapter,
} from './infrastructure/openaiLlm.adapter.js';
import {
  makeCancelAssistantFormController,
  makeConfirmApprovalController,
  makeCreateConversationController,
  makeDeleteConversationController,
  makeGetAssistantStatusController,
  makeGetConversationController,
  makeListConversationsController,
  makeReindexController,
  makeRejectApprovalController,
  makeSubmitAssistantFormController,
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
        summaryModel: env.OPENAI_SUMMARY_MODEL,
        jsonRepairModel: env.OPENAI_JSON_REPAIR_MODEL,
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
  registerFormTools(registry, {
    leads: deps.leads,
    customers: deps.customers,
    projects: deps.projects,
    identity: deps.identity,
  });

  const isPilotAdminOnly = () => true;
  const getStatus = new GetAssistantStatusUseCase(deps.settings, llm, isPilotAdminOnly);
  const createConversation = new CreateConversationUseCase(repo);
  const listConversations = new ListConversationsUseCase(repo);
  const getConversation = new GetConversationUseCase(repo);
  const deleteConversation = new DeleteConversationUseCase(repo);
  const submitFeedback = new SubmitMessageFeedbackUseCase(repo);
  const submitForm = new SubmitAssistantFormUseCase({
    repo,
    leads: deps.leads,
    projects: deps.projects,
    complaints: deps.complaints,
    todos: deps.todos,
    customers: deps.customers,
    stocks: deps.stocks,
    identity: deps.identity,
  });
  const cancelForm = new CancelAssistantFormUseCase(repo);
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
        usage: asyncHandler(async (req, res) => {
          if (env.NODE_ENV !== 'development') throw AppError.notFound('Not found.');
          const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
          const [usage, runs, feedback, actions] = await Promise.all([
            AiAuditLogModel.aggregate<{ input: number; output: number }>([
              { $match: { createdAt: { $gte: since } } },
              { $group: { _id: null, input: { $sum: '$promptTokens' }, output: { $sum: '$completionTokens' } } },
            ]),
            AiRunModel.aggregate<{ _id: string; count: number }>([
              { $match: { startedAt: { $gte: since } } },
              { $group: { _id: '$status', count: { $sum: 1 } } },
            ]),
            AiMessageModel.aggregate<{ _id: string; count: number }>([
              { $match: { role: 'assistant', createdAt: { $gte: since }, 'feedback.rating': { $in: ['up', 'down'] } } },
              { $group: { _id: '$feedback.rating', count: { $sum: 1 } } },
            ]),
            AiRunModel.aggregate<{ _id: { tool: string; status: string }; count: number }>([
              { $match: { startedAt: { $gte: since } } },
              { $unwind: '$actions' },
              { $group: { _id: { tool: '$actions.toolName', status: '$actions.status' }, count: { $sum: 1 } } },
              { $sort: { count: -1 } },
            ]),
          ]);
          sendSuccess(req, res, {
            since: since.toISOString(),
            model: env.OPENAI_CHAT_MODEL,
            summaryModel: env.OPENAI_SUMMARY_MODEL ?? env.OPENAI_CHAT_MODEL,
            jsonRepairModel: env.OPENAI_JSON_REPAIR_MODEL ?? env.OPENAI_CHAT_MODEL,
            embeddingModel: env.OPENAI_EMBEDDING_MODEL,
            inputTokens: usage[0]?.input ?? 0,
            outputTokens: usage[0]?.output ?? 0,
            runs: runs.map((item) => ({ status: item._id, count: item.count })),
            feedback: feedback.map((item) => ({ rating: item._id, count: item.count })),
            actions: actions.map((item) => ({ tool: item._id.tool, status: item._id.status, count: item.count })),
          });
        }),
        agentLogs: asyncHandler(async (req, res) => {
          const page = Math.max(1, Math.min(10000, Number.parseInt(String(req.query['page'] ?? '1'), 10) || 1));
          const logs = await AiAuditLogModel.find({ actions: { $elemMatch: { riskTier: { $ne: 'READ' } } } })
            .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 30).limit(30).lean();
          const users = await deps.identity.getUserSummaries([...new Set(logs.map((log) => String(log.userId)))]);
          const names = new Map(users.map((user) => [user.id, user.name]));
          sendSuccess(req, res, logs.map((log) => ({
            id: String(log._id),
            at: log.createdAt.toISOString(),
            by: names.get(String(log.userId)) ?? 'Unknown',
            actions: log.actions.filter((action) => action.riskTier !== 'READ').map((action) => ({
              status: action.status,
              summary: action.summary,
              beforeSummary: action.beforeSummary,
              afterSummary: action.afterSummary,
            })),
          })).filter((log) => log.actions.length > 0), 'OK');
        }),
        createConversation: makeCreateConversationController(createConversation),
        listConversations: makeListConversationsController(listConversations),
        getConversation: makeGetConversationController(getConversation),
        deleteConversation: makeDeleteConversationController(deleteConversation),
        sendMessage: makeStreamAssistantMessageController(runTurn),
        submitFeedback: makeSubmitMessageFeedbackController(submitFeedback),
        submitForm: makeSubmitAssistantFormController(submitForm),
        cancelForm: makeCancelAssistantFormController(cancelForm),
        confirmApproval: makeConfirmApprovalController(confirmApproval),
        rejectApproval: makeRejectApprovalController(rejectApproval),
        reindex: makeReindexController(runReindex),
        isPilotAdminOnly,
        verifyAdmin: async (id) => {
          const [user] = await deps.identity.getUserSummaries([id]);
          return Boolean(user?.active && user.role === 'ADMIN');
        },
      }),
  };
}
