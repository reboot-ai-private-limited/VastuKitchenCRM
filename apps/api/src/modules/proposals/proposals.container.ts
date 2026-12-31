import type { StocksPublicContract } from '@/modules/stocks/stocks.public.js';
import { brochureLibrary } from './infrastructure/brochureLibrary.js';
import { brochureLibraryRouter } from './interface/brochureLibrary.route.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { Router } from 'express';
import { env } from '@/config/env.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { EventBus } from '@/shared/events/appEvents.js';
import { withOperationIdempotency } from '@/shared/idempotency/operationIdempotency.js';
import { buildProposalRagDoc } from '@/shared/rag/ragDocuments.js';
import {
  ProposalAccess,
  ProposalLinks,
  ProposalViewBuilder,
} from './application/services/proposalSupport.js';
import { CreateProposalUseCase } from './application/usecases/createProposal.usecase.js';
import { DuplicateProposalUseCase } from './application/usecases/duplicateProposal.usecase.js';
import {
  GetPublicProposalUseCase,
  RecordProposalSeenUseCase,
} from './application/usecases/publicProposal.usecase.js';
import {
  GetProposalUseCase,
  ListProposalsUseCase,
} from './application/usecases/queries.usecase.js';
import { ProposalReminderQueriesUseCase } from './application/usecases/reminderQueries.usecase.js';
import { ProposalFilesUseCases } from './application/usecases/proposalFiles.usecase.js';
import { SendProposalUseCase } from './application/usecases/sendProposal.usecase.js';
import {
  GetProposalWhatsappTemplatesUseCase,
  SendProposalWhatsappUseCase,
} from './application/usecases/sendProposalWhatsapp.usecase.js';
import {
  UnconfiguredProposalMessenger,
  WaAgentProposalMessenger,
} from './infrastructure/waAgentProposalMessenger.adapter.js';
import { WaAgentClient } from '@/shared/whatsapp/waAgentClient.js';
import {
  DeleteProposalUseCase,
  SetProposalTypesUseCase,
  UpdateProposalUseCase,
} from './application/usecases/updateProposal.usecase.js';
import { TemplateResolver } from './application/services/templateResolver.js';
import {
  CreateTemplateUseCase,
  DeleteTemplateUseCase,
  DuplicateTemplateUseCase,
  GetTemplateUseCase,
  ListTemplatesUseCase,
  UpdateTemplateUseCase,
} from './application/usecases/templates.usecase.js';
import { MongoProposalTemplateStore } from './infrastructure/mongoProposalTemplate.adapter.js';
import { MongoPriceListStore } from './infrastructure/mongoPriceList.adapter.js';
import { PriceListUseCases } from './application/usecases/priceLists.usecase.js';
import { buildPriceListsRouter } from './interface/priceLists.route.js';
import { randomUUID } from 'node:crypto';
import { SettingsGateway } from './infrastructure/settings.adapter.js';
import { AppEventsProposalEvents } from './infrastructure/appEventsProposalEvents.adapter.js';
import { CryptoPublicToken } from './infrastructure/cryptoPublicToken.adapter.js';
import { IdentityUserDirectory } from './infrastructure/identityUserDirectory.adapter.js';
import { LeadsGateway } from './infrastructure/leadsGateway.adapter.js';
import { MongoNumberSequence } from './infrastructure/mongoNumberSequence.adapter.js';
import { MongoProposalInsights } from './infrastructure/mongoInsights.adapter.js';
import { MongoProposalRepository } from './infrastructure/mongoProposal.adapter.js';
import {
  makeCreateController,
  makeDeleteController,
  makeDuplicateController,
  makeGetController,
  makeCatalogController,
  makePublicPdfController,
  makeStaffPdfController,
  makeProposalFileControllers,
  makeListController,
  makePublicGetController,
  makePublicSeenController,
  makeSendController,
  makeSendWhatsappController,
  makeWhatsappTemplatesController,
  makeUpdateController,
  makeSetTypesController,
} from './interface/proposals.controller.js';
import { QuotationPdfUseCases } from './application/usecases/quotationPdf.usecase.js';
import { ReactPdfQuotation } from './infrastructure/reactPdfQuotation.adapter.js';
import { toProposalDto } from './interface/proposal.mapper.js';
import { makeTemplateControllers } from './interface/templates.controller.js';
import { buildTemplatesRouter } from './interface/templates.route.js';
import { buildProposalsRouter, buildPublicProposalsRouter } from './interface/proposals.route.js';
import type { ProposalsPublicContract } from './proposals.public.js';

export interface ProposalsContainer {
  contract: ProposalsPublicContract;
  /** Staff routes, mounted at /api/proposals. */
  buildRouter: () => Router;
  /** Template gallery and editor routes, mounted at /api/proposal-templates. */
  buildTemplatesRouter: () => Router;
  /** Cubicle price lists and colours, mounted at /api/price-lists. */
  buildPriceListsRouter: () => Router;
  /** No-login customer routes, mounted at /api/public/proposals. */
  buildPublicRouter: () => Router;
}

export interface ProposalsDeps {
  /** Leads' and identity's public contracts: the only ways proposals reaches them. */
  leads: LeadsPublicContract;
  identity: IdentityPublicContract;
  settings: SettingsPublicContract;
  events: EventBus;
  storage: StoragePort;
  /** Read-only product search (stock items) for the quotation builder. */
  stocks: StocksPublicContract;
  /** Refuses a product type that is not on the Admin's list. */
  checkProductTypes?: (keys: string[]) => Promise<void>;
}

export function buildProposalsContainer({
  leads,
  identity,
  settings,
  events,
  storage,
  stocks,
  checkProductTypes,
}: ProposalsDeps): ProposalsContainer {
  // 1. Adapters
  const rawProposals = new MongoProposalRepository();
  const numbers = new MongoNumberSequence();
  const tokens = new CryptoPublicToken();
  const gateway = new LeadsGateway(leads);
  const directory = new IdentityUserDirectory(identity);
  const proposalEvents = new AppEventsProposalEvents(events);
  const proposalSettings = new SettingsGateway(settings);
  const templateStore = new MongoProposalTemplateStore();

  const emitProposalRag = (p: Awaited<ReturnType<typeof rawProposals.findById>>) => {
    if (!p) return;
    events.emit(
      'rag.documentChanged',
      buildProposalRagDoc({
        id: p.id,
        leadId: p.leadId,
        number: p.number,
        title: p.title,
        kind: p.kind,
        status: p.status,
        customerName: p.customer.name,
        customerPhone: p.customer.phone,
        siteAddress: p.customer.siteAddress,
        quotedAmount: p.quotedAmount,
        total: p.total,
        notes: p.notes,
        terms: p.terms,
        items: p.items,
        fileNames: p.files.map((f) => f.name),
      }),
    );
  };

  const proposals: typeof rawProposals = {
    create: async (input) => {
      const created = await rawProposals.create(input);
      emitProposalRag(created);
      return created;
    },
    findById: (id) => rawProposals.findById(id),
    findByToken: (token) => rawProposals.findByToken(token),
    addActiveSeconds: (token, seconds) => rawProposals.addActiveSeconds(token, seconds),
    updateDraft: async (id, patch) => {
      const updated = await rawProposals.updateDraft(id, patch);
      if (updated) emitProposalRag(updated);
      return updated;
    },
    setFiles: async (id, files) => {
      const updated = await rawProposals.setFiles(id, files);
      if (updated) emitProposalRag(updated);
      return updated;
    },
    setTypes: (id, types) => rawProposals.setTypes(id, types),
    markConverted: (leadId, at) => rawProposals.markConverted(leadId, at),
    unmarkConverted: (leadId) => rawProposals.unmarkConverted(leadId),
    findSentForWin: (leadId, at) => rawProposals.findSentForWin(leadId, at),
    markConvertedIds: (ids, at) => rawProposals.markConvertedIds(ids, at),
    deleteById: async (id) => {
      const deleted = await rawProposals.deleteById(id);
      if (deleted) {
        events.emit('rag.documentDeleted', { sourceType: 'PROPOSAL', entityId: id });
      }
      return deleted;
    },
    markSent: async (id, sentAt, sentById) => {
      const updated = await rawProposals.markSent(id, sentAt, sentById);
      if (updated) emitProposalRag(updated);
      return updated;
    },
    recordWhatsappSend: async (id, send) => {
      const updated = await rawProposals.recordWhatsappSend(id, send);
      if (updated) emitProposalRag(updated);
      return updated;
    },
    recordSeen: async (token, at) => {
      const res = await rawProposals.recordSeen(token, at);
      if (res) emitProposalRag(res.proposal);
      return res;
    },
    findUnseenSent: (q) => rawProposals.findUnseenSent(q),
    findSeen: (q) => rawProposals.findSeen(q),
    findLatestSentByLead: (leadId, kind) => rawProposals.findLatestSentByLead(leadId, kind),
    list: (f) => rawProposals.list(f),
  };

  // 2. Services and use cases, depending only on ports
  const links = new ProposalLinks(env.WEB_BASE_URL);
  const access = new ProposalAccess(proposals, gateway);
  const views = new ProposalViewBuilder(directory, links, storage);
  const templates = new TemplateResolver(templateStore);

  const library = brochureLibrary(storage,()=>proposalSettings.company());
  const create = new CreateProposalUseCase(
    proposals,
    gateway,
    numbers,
    tokens,
    proposalSettings,
    templates,
    undefined,
    checkProductTypes,
    library.entry,
  );
  const update = new UpdateProposalUseCase(access, proposals, templates);
  const remove = new DeleteProposalUseCase(access, proposals);
  const get = new GetProposalUseCase(access, views);
  const list = new ListProposalsUseCase(proposals, gateway, views);
  const duplicate = new DuplicateProposalUseCase(access, proposals, gateway, numbers, tokens);
  const send = new SendProposalUseCase(
    access,
    proposals,
    gateway,
    links,
    views,
    proposalSettings,
    () => new Date(),
    proposalEvents,
  );
  const proposalTemplate = env.WA_AGENT_PROPOSAL_TEMPLATE_ID
    ? { id: env.WA_AGENT_PROPOSAL_TEMPLATE_ID }
    : env.WA_AGENT_PROPOSAL_TEMPLATE
      ? { name: env.WA_AGENT_PROPOSAL_TEMPLATE, language: env.WA_AGENT_PROPOSAL_LANGUAGE }
      : null;
  const messenger =
    env.WA_AGENT_API_KEY && env.WA_AGENT_PHONE_NUMBER_ID && proposalTemplate
      ? new WaAgentProposalMessenger(
          new WaAgentClient({
            apiKey: env.WA_AGENT_API_KEY,
            phoneNumberId: env.WA_AGENT_PHONE_NUMBER_ID,
            baseUrl: env.WA_AGENT_BASE_URL,
          }),
          proposalTemplate,
          env.WA_AGENT_PROPOSAL_PDF_TEMPLATE_ID ?? null,
        )
      : new UnconfiguredProposalMessenger();
  const sendWhatsapp = new SendProposalWhatsappUseCase(
    send,
    proposals,
    messenger,
    proposalSettings,
    views,
    links,
  );
  const quotationPdf = new QuotationPdfUseCases(
    proposals,
    access,
    new ReactPdfQuotation((publicId) => storage.imageUrls(publicId).url),
    proposalSettings,
  );
  const reminderQueries = new ProposalReminderQueriesUseCase(proposals);
  const getPublic = new GetPublicProposalUseCase(proposals, directory, proposalSettings, storage);
  const recordSeen = new RecordProposalSeenUseCase(proposals, gateway, proposalEvents);

  const templateControllers = makeTemplateControllers({
    list: new ListTemplatesUseCase(templateStore),
    get: new GetTemplateUseCase(templates),
    create: new CreateTemplateUseCase(templateStore),
    update: new UpdateTemplateUseCase(templateStore, templates),
    remove: new DeleteTemplateUseCase(templateStore, templates),
    duplicate: new DuplicateTemplateUseCase(templateStore, templates),
  });

  const insights = new MongoProposalInsights();
  const priceLists = new PriceListUseCases(new MongoPriceListStore(), storage, randomUUID);

  return {
    contract: {
      findUnseenSent: (window) => reminderQueries.unseen(window),
      findSeen: (window) => reminderQueries.seen(window),
      activitySummary: (from, to) => insights.activityByUser(from, to),
      latestSentTotals: (leadIds) => insights.latestSentTotals(leadIds),
      markConverted: (leadId, at) => proposals.markConverted(leadId, at),
      unmarkConverted: (leadId) => proposals.unmarkConverted(leadId),
      quotesForWin: async (leadId, at) =>
        (await proposals.findSentForWin(leadId, at)).map((p) => ({
          id: p.id,
          amount: p.quotedAmount,
          productTypes: p.productTypes,
        })),
      markConvertedIds: (ids, at) => proposals.markConvertedIds(ids, at),
      // A won lead's order value: the latest sent PROPOSAL's quoted amount (brochures have no price).
      getLatestSentTotal: async (leadId) =>
        (await proposals.findLatestSentByLead(leadId, 'FILES'))?.quotedAmount ?? null,
      listProposals: async (actor, query) => {
        const res = await list.execute(actor, query);
        return { items: res.items.map(toProposalDto), total: res.total };
      },
      getProposal: async (actor, proposalId) =>
        toProposalDto(await get.execute(actor, proposalId)),
      createDraft: (actor, body, opts) =>
        withOperationIdempotency('proposals.createDraft', actor.id, opts?.idempotencyKey, async () => {
          const created = await create.execute(actor, body);
          const [view] = await views.build([created]);
          return toProposalDto(view!);
        }),
      updateDraft: (actor, proposalId, body, opts) =>
        withOperationIdempotency('proposals.updateDraft', actor.id, opts?.idempotencyKey, async () => {
          const updated = await update.execute(actor, proposalId, body);
          const [view] = await views.build([updated]);
          return toProposalDto(view!);
        }),
      sendProposal: (actor, proposalId, opts) =>
        withOperationIdempotency('proposals.sendProposal', actor.id, opts?.idempotencyKey, async () => {
          const res = await send.execute(actor, proposalId);
          return {
            proposal: toProposalDto(res.view),
            publicUrl: res.publicUrl,
            whatsappUrl: res.whatsappUrl,
          };
        }),
      sendProposalWhatsapp: async (actor, proposalId, body) => {
        const res = await sendWhatsapp.execute(actor, proposalId, body);
        return {
          proposal: toProposalDto(res.view),
          publicUrl: res.publicUrl,
          whatsappUrl: res.whatsappUrl,
          sentTo: res.sentTo,
          delivery: res.delivery,
        };
      },
    },
    buildRouter: () =>
      buildProposalsRouter({
        library: brochureLibraryRouter(library),
        create: makeCreateController(create, views),
        list: makeListController(list),
        get: makeGetController(get),
        pdf: makeStaffPdfController(quotationPdf),
        catalog: makeCatalogController(stocks.searchCatalog),
        ...makeProposalFileControllers(
          new ProposalFilesUseCases(access, proposals, storage, views),
        ),
        update: makeUpdateController(update, views),
        setTypes: makeSetTypesController(
          new SetProposalTypesUseCase(access, proposals, checkProductTypes),
          views,
        ),
        remove: makeDeleteController(remove),
        duplicate: makeDuplicateController(duplicate, views),
        send: makeSendController(send),
        sendWhatsapp: makeSendWhatsappController(sendWhatsapp),
        whatsappTemplates: makeWhatsappTemplatesController(
          new GetProposalWhatsappTemplatesUseCase(messenger, proposalSettings),
        ),
      }),
    buildTemplatesRouter: () => buildTemplatesRouter(templateControllers),
    buildPriceListsRouter: () => buildPriceListsRouter(priceLists),
    buildPublicRouter: () =>
      buildPublicProposalsRouter({
        get: makePublicGetController(getPublic),
        pdf: makePublicPdfController(quotationPdf),
        seen: makePublicSeenController(recordSeen),
        active: makePublicSeenController(recordSeen, true),
      }),
  };
}
