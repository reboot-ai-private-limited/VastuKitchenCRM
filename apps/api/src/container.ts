import type { RoleName } from '@vastu/contracts';
import { buildHealthContainer } from '@/modules/health/health.container.js';
import { buildIdentityContainer } from '@/modules/identity/identity.container.js';
import { buildLeadsContainer } from '@/modules/leads/leads.container.js';
import { buildNotificationsContainer } from '@/modules/notifications/notifications.container.js';
import { buildProjectsContainer } from '@/modules/projects/projects.container.js';
import { buildProposalsContainer } from '@/modules/proposals/proposals.container.js';
import { buildSettingsContainer } from '@/modules/settings/settings.container.js';
import { buildCustomersContainer } from '@/modules/customers/customers.container.js';
import { buildComplaintsContainer } from '@/modules/complaints/complaints.container.js';
import { buildDashboardContainer } from '@/modules/dashboard/dashboard.container.js';
import { buildDailyReportContainer } from '@/modules/daily-report/dailyReport.container.js';
import { buildStocksContainer } from '@/modules/stocks/stocks.container.js';
import { buildAuditContainer } from '@/modules/audit/audit.container.js';
import { buildInventoryContainer } from '@/modules/inventory/inventory.container.js';
import { buildHrContainer } from '@/modules/hr/hr.container.js';
import { buildDocsContainer } from '@/modules/docs/docs.container.js';
import { buildBoqContainer } from '@/modules/boq/boq.container.js';
import { buildGatePassContainer } from '@/modules/gatepass/gatepass.container.js';
import { buildTodosContainer } from '@/modules/todos/todos.container.js';
import { buildAccessContainer } from '@/modules/access/access.container.js';
import { buildOperationsContainer } from '@/modules/operations/operations.container.js';
import { buildRemindersContainer } from '@/modules/reminders/reminders.container.js';
import { buildWhatsappContainer } from '@/modules/whatsapp/whatsapp.container.js';
import { buildAssistantContainer } from '@/modules/assistant/assistant.container.js';
import { MongoKnowledgeBackfillSource } from './knowledgeBackfill.js';
import { ComplaintModel } from '@/modules/complaints/infrastructure/complaint.schemas.js';
import { DocFileModel } from '@/modules/docs/infrastructure/doc.schemas.js';
import { LeadDesignModel } from '@/modules/leads/infrastructure/leadDesign.schema.js';
import { LeadVisitModel } from '@/modules/leads/infrastructure/leadVisit.schema.js';
import { OpsModel } from '@/modules/operations/infrastructure/ops.schema.js';
import { ProjectCommentModel } from '@/modules/projects/infrastructure/projectComment.schema.js';
import { ProjectModel } from '@/modules/projects/infrastructure/project.schema.js';
import { ProjectPostModel } from '@/modules/projects/infrastructure/projectPost.schema.js';
import { ProductModel } from '@/modules/inventory/infrastructure/product.schema.js';
import { ProposalModel } from '@/modules/proposals/infrastructure/proposal.schema.js';
import { TodoCommentModel, TodoModel } from '@/modules/todos/infrastructure/todo.schemas.js';
import { can } from '@/shared/access/permissions.js';
import { createEventBus, type EventBus } from '@/shared/events/appEvents.js';
import { env } from '@/config/env.js';
import { GeminiImageGenerator } from '@/modules/design-studio/gemini.js';
import { OpenAiImageGenerator } from '@/modules/design-studio/openai.js';
import { DesignStudioService } from '@/modules/design-studio/service.js';
import { AiDesignModel } from '@/modules/design-studio/schema.js';
import { MongoDesignStore } from '@/modules/design-studio/store.js';
import { createStorage } from '@/shared/storage/createStorage.js';
import type { UploadRelayDeps } from '@/shared/storage/uploadRelay.route.js';

/** Top-level composition root. Add each new module's container here and in `AppContainers`. */
export interface AppContainers {
  health: ReturnType<typeof buildHealthContainer>;
  identity: ReturnType<typeof buildIdentityContainer>;
  settings: ReturnType<typeof buildSettingsContainer>;
  notifications: ReturnType<typeof buildNotificationsContainer>;
  leads: ReturnType<typeof buildLeadsContainer>;
  proposals: ReturnType<typeof buildProposalsContainer>;
  designStudio: DesignStudioService;
  projects: ReturnType<typeof buildProjectsContainer>;
  todos: ReturnType<typeof buildTodosContainer>;
  boq: ReturnType<typeof buildBoqContainer>;
  gatepass: ReturnType<typeof buildGatePassContainer>;
  docs: ReturnType<typeof buildDocsContainer>;
  complaints: ReturnType<typeof buildComplaintsContainer>;
  customers: ReturnType<typeof buildCustomersContainer>;
  hr: ReturnType<typeof buildHrContainer>;
  stocks: ReturnType<typeof buildStocksContainer>;
  audit: ReturnType<typeof buildAuditContainer>;
  inventory: ReturnType<typeof buildInventoryContainer>;
  dashboard: ReturnType<typeof buildDashboardContainer>;
  dailyReport: ReturnType<typeof buildDailyReportContainer>;
  operations: ReturnType<typeof buildOperationsContainer>;
  access: ReturnType<typeof buildAccessContainer>;
  reminders: ReturnType<typeof buildRemindersContainer>;
  whatsapp: ReturnType<typeof buildWhatsappContainer>;
  assistant: ReturnType<typeof buildAssistantContainer>;
  uploadRelay: UploadRelayDeps;
  /** In-process bus; modules above subscribe to what modules below announce. */
  events: EventBus;
}

export function buildContainers(): AppContainers {
  const events = createEventBus();
  // Built bottom-up, by tier: a module may only be given contracts of modules below it.
  // Asked per request, after identity (below) is built.
  const settings = buildSettingsContainer((actor) => identity.isSuperAdmin(actor));
  const identity = buildIdentityContainer();
  const notifications = buildNotificationsContainer(identity.contract);
  const storage = createStorage();
  const checkProductTypes = (keys: string[]) => settings.productTypes.assertKnown(keys);
  const leads = buildLeadsContainer({
    checkProductTypes,
    identity: identity.contract,
    settings: settings.contract,
    events,
    storage,
  });
  const audit = buildAuditContainer({
    identity: identity.contract,
    isSuperAdmin: (actor) => identity.isSuperAdmin(actor),
  });
  // The BOQ module is built after inventory and to-dos (it needs both), so they reach it lazily.
  let boqLines: ((projectId: string) => Promise<number>) | undefined;
  let boqReady: ((projectId: string) => Promise<boolean | null>) | undefined;
  let boqMoved: ((variantIds: string[]) => Promise<void>) | undefined;
  let projectLookup: ReturnType<typeof buildProjectsContainer>['contract'] | undefined;
  let todoLookup: ReturnType<typeof buildTodosContainer>['contract'] | undefined;
  let boqCutPlanned: ((variantIds: string[]) => Promise<boolean>) | undefined;
  const inventory = buildInventoryContainer({
    cutPlanned: async (ids) => (await boqCutPlanned?.(ids)) ?? false,
    projects: {
      dispatchPending: async (id) => (await todoLookup?.dispatchPending(id)) ?? null,
      canSee: async (actor, id) =>
        ((await projectLookup?.filterAccessible({ id: actor.id, role: actor.role as RoleName }, [id])) ?? []).length > 0,
      wentEarly: async (actor, projectId, what) => {
        const dispatch = await todoLookup?.dispatchPending(projectId);
        await projectLookup?.recordActivity(projectId, {
          type: 'EARLY_DELIVERY',
          actorId: actor.id,
          data: { ...(dispatch ? { todoId: dispatch.todoId, todoTitle: dispatch.title } : {}), number: what.number, reason: what.reason },
        });
        const [project] = (await projectLookup?.getProjectNames([projectId])) ?? [];
        for (const userId of await identity.contract.getActiveAdminIds()) {
          if (userId === actor.id) continue;
          await notifications.contract.notify({
            userId,
            type: 'DELIVERY_EARLY',
            title: 'Delivered before Dispatch',
            body: `${what.number} for ${project?.name ?? 'a project'}: ${what.reason}`,
            ...(dispatch ? { ref: { kind: 'TODO' as const, id: dispatch.todoId, projectId } } : { ref: { kind: 'PROJECT' as const, id: projectId } }),
            dedupeKey: `delivery-early:${what.number}`,
          });
        }
      },
      names: async (ids) => (await projectLookup?.getProjectNames(ids)) ?? [],
      find: async (id) => (await projectLookup?.getProjectBasics(id)) ?? null,
      uncleared: async (ids) =>
        (await ProjectModel.find({ _id: { $in: ids }, paymentClearedAt: null }, { _id: 1 }).lean()).map((p) =>
          String(p._id),
        ),
    },
    audit: audit.contract,
    identity: identity.contract,
    storage,
    settings: settings.contract,
    onStockMoved: (ids) => boqMoved?.(ids) ?? Promise.resolve(),
  });
  const stocks = buildStocksContainer({ stocks: inventory.legacyStocks });
  const proposals = buildProposalsContainer({
    checkProductTypes,
    leads: leads.contract,
    stocks: stocks.contract,
    identity: identity.contract,
    settings: settings.contract,
    events,
    storage,
  });
  const projects = buildProjectsContainer({
    leads: leads.contract,
    proposals: proposals.contract,
    identity: identity.contract,
    notifications: notifications.contract,
    settings: settings.contract,
    storage,
    events,
  });
  projectLookup = projects.contract;
  const operations = buildOperationsContainer({
    events,
    projects: projects.contract,
    identity: identity.contract,
    notifications: notifications.contract,
    storage,
  });
  const todos = buildTodosContainer({
    boqLineCount: (projectId) => boqLines?.(projectId) ?? Promise.resolve(1),
    boqReady: (projectId) => boqReady?.(projectId) ?? Promise.resolve(null),
    projects: projects.contract,
    identity: identity.contract,
    notifications: notifications.contract,
    storage,
    operations: operations.contract,
    events,
    leadMeasurements: leads.contract.measurementsOfLead,
    audit: audit.contract,
  });
  todoLookup = todos.contract;
  const docs = buildDocsContainer({
    audit: audit.contract,
    leads: leads.contract,
    projects: projects.contract,
    identity: identity.contract,
    notifications: notifications.contract,
    settings: settings.contract,
    storage,
    events,
  });
  const complaints = buildComplaintsContainer({
    projects: projects.contract,
    identity: identity.contract,
    notifications: notifications.contract,
    storage,
    events,
  });
  const customers = buildCustomersContainer({
    leads: leads.contract,
    projects: projects.contract,
    identity: identity.contract,
  });
  const boq = buildBoqContainer({
    projects: projects.contract,
    todos: todos.contract,
    customers: customers.contract,
    inventory: inventory.contract,
    audit: audit.contract,
    settings: settings.contract,
  });
  boqLines = (projectId) => boq.contract.lineCount(projectId);
  boqReady = (projectId) => boq.contract.materialReady(projectId);
  boqMoved = (ids) => boq.contract.onStockMoved(ids);
  boqCutPlanned = (ids) => boq.contract.cutPlanned(ids);
  const gatepass = buildGatePassContainer({
    projects: projects.contract,
    todos: todos.contract,
    boq: boq.contract,
    identity: identity.contract,
    settings: settings.contract,
    audit: audit.contract,
  });
  const hr = buildHrContainer({
    identity: identity.contract,
    settings: settings.contract,
    storage,
  });
  const reminders = buildRemindersContainer({
    leads: leads.contract,
    proposals: proposals.contract,
    todos: todos.contract,
    complaints: complaints.contract,
    operations: operations.contract,
    notifications: notifications.contract,
    identity: identity.contract,
    settings: settings.contract,
  });

  const dashboard = buildDashboardContainer({
    leads: leads.contract,
    proposals: proposals.contract,
    projects: projects.contract,
    complaints: complaints.contract,
    todos: todos.contract,
    hr: hr.contract,
    identity: identity.contract,
    settings: settings.contract,
  });

  const dailyReport = buildDailyReportContainer({
    leads: leads.contract,
    todos: todos.contract,
    gatepass: gatepass.contract,
    complaints: complaints.contract,
    hr: hr.contract,
    identity: identity.contract,
    settings: settings.contract,
    isSuperAdmin: (actor) => identity.isSuperAdmin(actor),
    refreshAttendance: () => hr.syncPunches(),
  });

  const uploadRelay: UploadRelayDeps = {
    async isInUse(publicId) {
      const inImages = { 'images.publicId': publicId };
      const hits = await Promise.all([
        ProjectPostModel.exists(inImages),
        ProjectCommentModel.exists(inImages),
        TodoModel.exists({
          $or: [inImages, { 'files.publicId': publicId }, { 'measurements.files.publicId': publicId }],
        }),
        TodoCommentModel.exists(inImages),
        ComplaintModel.exists({
          $or: [
            inImages,
            { 'resolutionImages.publicId': publicId },
            { 'comments.images.publicId': publicId },
          ],
        }),
        DocFileModel.exists({ publicId }),
        LeadVisitModel.exists({ 'media.publicId': publicId }),
        LeadDesignModel.exists({ 'media.publicId': publicId }),
        OpsModel.exists({
          $or: [
            { 'stages.items.files.publicId': publicId },
            { 'requirements.media.publicId': publicId },
          ],
        }),
        ProposalModel.exists({ 'files.publicId': publicId }),
        AiDesignModel.exists({ publicId }),
        ProductModel.exists({
          $or: [{ 'image.publicId': publicId }, { 'variants.image.publicId': publicId }],
        }),
      ]);
      return hits.some(Boolean);
    },
    async canDelete(actor, publicId) {
      if (actor.role === 'ADMIN') return true;
      const prefix = `${storage.rootFolder}/`;
      const rel = publicId.startsWith(prefix) ? publicId.slice(prefix.length) : '';
      const proj = rel.match(/^projects\/([a-f0-9]{24})\//);
      if (proj?.[1]) {
        try {
          await projects.contract.getProjectAccess(actor, proj[1]);
          return true;
        } catch {
          return false;
        }
      }
      const lead = rel.match(/^leads\/([a-f0-9]{24})\//);
      if (lead?.[1]) {
        try {
          await leads.contract.getLeadForProposal(actor, lead[1]);
          return true;
        } catch {
          return false;
        }
      }
      if (rel.startsWith('proposals/')) {
        return actor.role !== 'CUSTOMER' && can(actor.role, 'proposals', 'EDIT');
      }
      return false;
    },
  };

    const access = buildAccessContainer({ identity: identity.contract });
    const whatsapp = buildWhatsappContainer({
      leads: leads.contract,
      settings: settings.contract,
      events,
    });
    const designStudio = new DesignStudioService({
      store: new MongoDesignStore(),
      storage,
      leads: leads.contract,
      whatsapp: whatsapp.contract,
      templateId: env.WA_AGENT_DESIGN_TEMPLATE_ID ?? null,
      companyName: () => settings.contract.get('company.name'),
      identity: identity.contract,
      productTypes: () => settings.productTypes.list(),
      // OpenAI when its key is set, otherwise Gemini.
      generator: env.OPENAI_API_KEY
        ? new OpenAiImageGenerator(env.OPENAI_API_KEY, env.OPENAI_IMAGE_MODEL, env.OPENAI_BASE_URL)
        : env.GEMINI_API_KEY
          ? new GeminiImageGenerator(env.GEMINI_API_KEY, env.GEMINI_IMAGE_MODEL)
          : null,
      dailyLimit: env.AI_DESIGN_DAILY_LIMIT,
    });
    return {
      health: buildHealthContainer(),
      settings,
      identity,
      notifications,
      leads,
      proposals,
      designStudio,
      projects,
      todos,
      boq,
      gatepass,
      docs,
      complaints,
      customers,
      hr,
      stocks,
      audit,
      inventory,
      dashboard,
      dailyReport,
      operations,
      access,
      reminders,
      whatsapp,
      assistant: buildAssistantContainer({
        settings: settings.contract,
        identity: identity.contract,
        access: access.contract,
        projects: projects.contract,
        operations: operations.contract,
        todos: todos.contract,
        docs: docs.contract,
        complaints: complaints.contract,
        hr: hr.contract,
        stocks: stocks.contract,
        reminders: reminders.contract,
        leads: leads.contract,
        customers: customers.contract,
        proposals: proposals.contract,
        whatsapp: whatsapp.contract,
        dashboard: dashboard.contract,
        backfillSource: new MongoKnowledgeBackfillSource(),
      }),
      uploadRelay,
      events,
    };
}
