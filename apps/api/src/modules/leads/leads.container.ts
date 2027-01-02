import { UpdateLeadCoordinatesUseCase } from './application/usecases/updateLeadCoordinates.usecase.js';
import { AppError } from '@/shared/errors/AppError.js';
import { LEAD_WORK_KINDS } from '@vastu/contracts';
import { isValidObjectId } from 'mongoose';
import type { Router } from 'express';
import { env } from '@/config/env.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { EventBus } from '@/shared/events/appEvents.js';
import { withOperationIdempotency } from '@/shared/idempotency/operationIdempotency.js';
import { buildLeadRagDoc } from '@/shared/rag/ragDocuments.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { LeadAccess, type TeamLeadSwitch } from './application/services/leadAccess.js';
import { LeadViewBuilder } from './application/services/leadViews.js';
import { BulkAssignLeadsUseCase } from './application/usecases/bulkAssign.usecase.js';
import { AssignLeadUseCase } from './application/usecases/assignLead.usecase.js';
import {
  EstimatorCandidatesUseCase,
  SetEstimatorsUseCase,
} from './application/usecases/estimators.usecase.js';
import { ChangeLeadStatusUseCase } from './application/usecases/changeLeadStatus.usecase.js';
import {
  GetCallStatsUseCase,
  ListCallsUseCase,
  RecordCallUseCase,
} from './application/usecases/calls.usecase.js';
import { CreateLeadUseCase } from './application/usecases/createLead.usecase.js';
import {
  AddCustomerLeadUseCase,
  UpdateCustomerContactUseCase,
  FindCustomerLeadUseCase,
  ListCustomerLeadsUseCase,
  StartNewProjectUseCase,
  toCustomerLead,
} from './application/usecases/customerLeads.usecase.js';
import { GetLeadUseCase } from './application/usecases/getLead.usecase.js';
import { ImportLeadsUseCase } from './application/usecases/importLeads.usecase.js';
import {
  GetLeadJourneyUseCase,
  RecordProjectEventUseCase,
} from './application/usecases/projectHooks.usecase.js';
import { ReminderQueriesUseCase } from './application/usecases/reminderQueries.usecase.js';
import { ListLeadsUseCase } from './application/usecases/listLeads.usecase.js';
import { GetLeadTimelineUseCase } from './application/usecases/timeline.usecase.js';
import {
  GetLeadForProposalUseCase,
  RecordProposalSeenUseCase,
  RecordProposalSentUseCase,
} from './application/usecases/proposalHooks.usecase.js';
import { UpdateLeadUseCase } from './application/usecases/updateLead.usecase.js';
import {
  CompleteLeadDesignUseCase,
  SetMeasurementDeletedUseCase,
  ListLeadDesignsUseCase,
  SignLeadDesignUploadUseCase,
} from './application/usecases/designs.usecase.js';
import {
  ListVisitsUseCase,
  RecordVisitUseCase,
  SignVisitMediaUploadUseCase,
} from './application/usecases/visits.usecase.js';
import { AppEventsLeadEvents } from './infrastructure/appEventsLeadEvents.adapter.js';
import { IdentityUserDirectory } from './infrastructure/identityUserDirectory.adapter.js';
import { MongoLeadInsights } from './infrastructure/mongoInsights.adapter.js';
import { MongoCallRepository } from './infrastructure/mongoCall.adapter.js';
import { MongoLeadDesignRepository } from './infrastructure/mongoDesign.adapter.js';
import { MongoLeadActivityRepository } from './infrastructure/mongoLeadActivity.adapter.js';
import { MongoLeadRepository } from './infrastructure/mongoLead.adapter.js';
import { LeadModel } from './infrastructure/lead.schema.js';
import { MongoVisitRepository } from './infrastructure/mongoVisit.adapter.js';
import {
  makeAssignLeadController,
  makeAssignOptionsController,
  makeBulkAssignController,
  makeSetEstimatorsController,
  makeEstimatorCandidatesController,
  makeCallStatsController,
  makeChangeStatusController,
  makeCompleteLeadDesignController,
  makeCreateLeadController,
  makeGetLeadController,
  makeUpdateCoordinatesController,
  makeImportLeadsController,
  makeListCallsController,
  makeSetMeasurementDeletedController,
  makeListLeadDesignsController,
  makeListLeadsController,
  makeListVisitsController,
  makeRecordCallController,
  makeRecordVisitController,
  makeSignLeadDesignUploadController,
  makeSignVisitMediaUploadController,
  makeTimelineController,
  makeUpdateLeadController,
  makeAddMemberController,
  makeRemoveMemberController,
  makeTeamCandidatesController,
} from './interface/leads.controller.js';
import { LeadProgress } from './application/services/leadProgress.js';
import { LeadTeamUseCase } from './application/usecases/team.usecase.js';
import { toActivityDto, toCallDto, toLeadDto } from './interface/lead.mapper.js';
import { buildLeadsRouter } from './interface/leads.route.js';
import { createBusinessClock } from '@/shared/time/businessClock.js';
import type { LeadsPublicContract } from './leads.public.js';

export interface LeadsContainer {
  contract: LeadsPublicContract;
  buildRouter: () => Router;
}

export interface LeadsDeps {
  /** Identity's public contract: the only way leads reaches users. */
  identity: IdentityPublicContract;
  /** Where the "stuck after N days" value lives (Admin-editable). */
  settings: SettingsPublicContract;
  events: EventBus;
  storage: StoragePort;
  /** Refuses a product interest that is not on the Admin's list. */
  checkProductTypes?: (keys: string[]) => Promise<void>;
}

export function buildLeadsContainer({
  identity,
  settings,
  events,
  storage,
  checkProductTypes,
}: LeadsDeps): LeadsContainer {
  // 1. Adapters
  const rawLeads = new MongoLeadRepository();
  const rawCalls = new MongoCallRepository();
  const rawVisits = new MongoVisitRepository();
  const designs = new MongoLeadDesignRepository();
  const activities = new MongoLeadActivityRepository();
  const directory = new IdentityUserDirectory(identity);
  const leadEvents = new AppEventsLeadEvents(events);

  const emitLeadRagById = async (leadId: string) => {
    const lead = await rawLeads.findById(leadId);
    if (!lead) return;
    const [callRows, visitRows] = await Promise.all([
      rawCalls.listByLead(leadId),
      rawVisits.listByLead(leadId),
    ]);
    events.emit(
      'rag.documentChanged',
      buildLeadRagDoc({
        id: lead.id,
        name: lead.name,
        phone: lead.phone,
        altPhone: lead.altPhone,
        city: lead.city,
        status: lead.status,
        source: lead.source,
        productsOfInterest: lead.productsOfInterest,
        notes: lead.notes,
        nextAction: lead.nextAction,
        lostReason: lead.lostReason,
        callNotes: callRows.map((c) => c.note ?? '').filter(Boolean),
        visitNotes: visitRows.map((v) => v.note ?? '').filter(Boolean),
      }),
    );
  };

  const leads: typeof rawLeads = {
    findById: (id) => rawLeads.findById(id),
    findByPhone: (phone) => rawLeads.findByPhone(phone),
    findByPhones: (phones) => rawLeads.findByPhones(phones),
    create: async (input) => {
      const created = await rawLeads.create(input);
      void emitLeadRagById(created.id);
      return created;
    },
    update: async (id, patch) => {
      const updated = await rawLeads.update(id, patch);
      if (updated) void emitLeadRagById(updated.id);
      return updated;
    },
    findByIds: (ids) => rawLeads.findByIds(ids),
    findByCustomerId: (customerId) => rawLeads.findByCustomerId(customerId),
    findStuck: (q) => rawLeads.findStuck(q),
    list: (f) => rawLeads.list(f),
  };

  const calls: typeof rawCalls = {
    record: async (input) => {
      const res = await rawCalls.record(input);
      if (res.created) void emitLeadRagById(input.leadId);
      return res;
    },
    listByLead: (leadId) => rawCalls.listByLead(leadId),
    statsByUser: (from, to) => rawCalls.statsByUser(from, to),
  };

  const visits: typeof rawVisits = {
    create: async (input) => {
      const created = await rawVisits.create(input);
      void emitLeadRagById(input.leadId);
      return created;
    },
    listByLead: (leadId) => rawVisits.listByLead(leadId),
  };

  /** Login numbers by customer id, for the leads that have an account. */
  const loginNumbers = async (docs: Array<{ customerId?: unknown }>) => {
    const ids = docs.flatMap((d) => (d.customerId ? [String(d.customerId)] : []));
    const accounts = await identity.getCustomerNumbers({ ids });
    return new Map(accounts.map((a) => [a.id, a.phones]));
  };

  // 2. Shared services and use cases, depending only on ports
  const clock = createBusinessClock(env.BUSINESS_TIMEZONE);
  const leadersSeeUnassigned = () => settings.get('leads.leadersHandOutUnassigned');
  const teamLeadSwitch: TeamLeadSwitch = (role) =>
    settings.get(
      role === 'MEASUREMENT' ? 'leads.measurementLeadAssigns' : 'leads.estimationLeadAssigns',
    );
  const access = new LeadAccess(leads, leadersSeeUnassigned, teamLeadSwitch);
  const progress = new LeadProgress(leads, activities, leadEvents);
  const stuckDays = () => settings.get('leads.stuckDays');
  const views = new LeadViewBuilder(directory, stuckDays, undefined, teamLeadSwitch, () =>
    settings.get('projects.autoCreateOnWon'),
  );
  const getLead = new GetLeadUseCase(access, views);
  const createLead = new CreateLeadUseCase(leads, activities, undefined, leadEvents, () =>
    settings.get('leads.autoAssignToCreator'),
    checkProductTypes,
  );
  const listLeads = new ListLeadsUseCase(
    leads,
    views,
    stuckDays,
    clock,
    undefined,
    leadersSeeUnassigned,
    teamLeadSwitch,
  );
  const updateLead = new UpdateLeadUseCase(access, leads, views, checkProductTypes, (customerId, phone) =>
    identity.setFirstCustomerPhone(customerId, phone),
  );
  const assignLead = new AssignLeadUseCase(leads, activities, directory, leadEvents, views, undefined, leadersSeeUnassigned);
  const bulkAssign = new BulkAssignLeadsUseCase(leads, activities, directory, leadEvents, undefined, leadersSeeUnassigned);
  const setEstimators = new SetEstimatorsUseCase(access, leads, directory, leadEvents, views);
  const team = new LeadTeamUseCase(
    access,
    leads,
    activities,
    directory,
    leadEvents,
    views,
    undefined,
    progress,
  );
  const changeStatus = new ChangeLeadStatusUseCase(
    access,
    leads,
    activities,
    directory,
    leadEvents,
    views,
    undefined,
    team,
  );
  const timeline = new GetLeadTimelineUseCase(access, activities, directory);
  const recordCall = new RecordCallUseCase(
    access,
    calls,
    leads,
    activities,
    directory,
    undefined,
    () => env.FEATURE_CALL_LOGGING === 'on',
  );
  const listCalls = new ListCallsUseCase(access, calls, directory);
  const callStats = new GetCallStatsUseCase(calls, directory, undefined, clock);
  const insights = new MongoLeadInsights();
  const signVisitMedia = new SignVisitMediaUploadUseCase(access, storage);
  const recordVisit = new RecordVisitUseCase(
    access,
    visits,
    activities,
    directory,
    storage,
    env.VISIT_MAX_MEDIA,
    undefined,
    progress,
  );
  const listVisits = new ListVisitsUseCase(access, visits, directory);
  const signDesignMedia = new SignLeadDesignUploadUseCase(access, storage);
  const completeDesign = new CompleteLeadDesignUseCase(
    access,
    leads,
    designs,
    activities,
    directory,
    leadEvents,
    storage,
    env.VISIT_MAX_MEDIA,
    undefined,
    progress,
  );
  const listDesigns = new ListLeadDesignsUseCase(access, designs, directory);
  const importLeads = new ImportLeadsUseCase(leads, activities);
  const reminderQueries = new ReminderQueriesUseCase(leads);
  const recordProjectEvent = new RecordProjectEventUseCase(activities);
  const getLeadJourney = new GetLeadJourneyUseCase(access, activities, directory);
  const getLeadForProposal = new GetLeadForProposalUseCase(access);
  const recordProposalSent = new RecordProposalSentUseCase(access, leads, activities);
  const recordProposalSeen = new RecordProposalSeenUseCase(activities);
  const listCustomerLeads = new ListCustomerLeadsUseCase(leads);
  const findCustomerLead = new FindCustomerLeadUseCase(leads);
  const addCustomerLead = new AddCustomerLeadUseCase(leads, activities);
  const updateCustomerContact = new UpdateCustomerContactUseCase(leads);
  const startNewProject = new StartNewProjectUseCase(leads, activities);

  return {
    contract: {
      callStats: (from, to) => calls.statsByUser(from, to),
      dashboardCounts: async (from, to) => ({
        byStatus: await insights.countsByStatus(),
        createdInRange: await insights.createdBetween(from, to),
      }),
      activitySummary: (from, to) => insights.activityByUser(from, to),
      recentStaffActions: (actor, userId, from, to) => {
        if (actor.role !== 'ADMIN') throw AppError.forbidden();
        return insights.recentStaffActions(userId, from, to);
      },
      dailyWork: (from, to) => insights.workByUser(from, to),
      openLeadIds: (limit) => insights.openLeadIds(limit),
      wonLeadIds: (from, to, limit) => insights.wonLeadIds(from, to, limit),
      wonLeads: (from, to, limit) => insights.wonLeads(from, to, limit),
      ownedLeadIds: async (ownerIds, restrictTo) => {
        const ids = await LeadModel.distinct('_id', {
          assignedToId: { $in: ownerIds },
          ...(restrictTo && { _id: { $in: restrictTo } }),
        });
        return ids.map(String);
      },
      getLeadStates: (ids) => reminderQueries.states(ids),
      measurementsOfLead: async (leadId) =>
        (await designs.listByLead(leadId, 'MEASUREMENT')).map((d) => ({
          id: d.id,
          note: d.note,
          userId: d.userId,
          at: d.at,
          files: d.media.map((m, i) => ({
            publicId: m.publicId,
            fileName: m.fileName ?? `${m.kind.toLowerCase()} ${i + 1}`,
            resourceType: m.resourceType ?? (m.kind === 'IMAGE' ? 'image' : m.kind === 'VIDEO' ? 'video' : 'raw'),
          })),
        })),
      workFilesOfLead: async (leadId) =>
        (
          await Promise.all(
            LEAD_WORK_KINDS.map(async (kind) =>
              (await designs.listByLead(leadId, kind)).flatMap((d) =>
                d.media.map((m, i) => ({
                  kind,
                  publicId: m.publicId,
                  fileName:
                    m.fileName ??
                    `${kind.toLowerCase()} ${d.at.toISOString().slice(0, 10)} (${i + 1})`,
                  mediaKind: m.kind,
                  resourceType: m.resourceType === 'image' ? ('image' as const) : ('raw' as const),
                  format: m.format,
                  bytes: m.bytes,
                })),
              ),
            ),
          )
        ).flat(),
      findStuckLeads: (query) => reminderQueries.findStuck(query),
      getFinalEstimate: async (actor, leadId, id) => {
        const entries = await listDesigns.execute(actor, leadId, 'ESTIMATE');
        return entries.find(({ design }) => design.id === id && design.final && !design.deletedAt)?.design.media ?? [];
      },
      getLeadForProposal: (actor, leadId) => getLeadForProposal.execute(actor, leadId),
      recordProposalSent: (actor, leadId, info) => recordProposalSent.execute(actor, leadId, info),
      recordProposalSeen: (leadId, info) => recordProposalSeen.execute(leadId, info),
      recordProjectEvent: (leadId, event) => recordProjectEvent.execute(leadId, event),
      getLeadJourney: (actor, leadId) => getLeadJourney.execute(actor, leadId),
      listCustomerLeads: (actor, query) => listCustomerLeads.execute(actor, query),
      findCustomerLeads: async (customerIds) => {
        const docs = await LeadModel.find({ customerId: { $in: customerIds } }).select('_id').lean();
        return (await leads.findByIds(docs.map((d) => String(d._id)))).filter((l) => l.customerId).map(toCustomerLead);
      },
      customerIdsByProduct: async (type) =>
        (await LeadModel.distinct('customerId', { productsOfInterest: type, customerId: { $ne: null } })).map(String),
      customerIdsWithLead: async (customerIds) =>
        (await LeadModel.distinct('customerId', { customerId: { $in: customerIds } })).map(String),
      findCustomerLead: (actor, customerId) => findCustomerLead.execute(actor, customerId),
      addCustomerLead: (actor, input) => addCustomerLead.execute(actor, input),
      updateCustomerContact: (actor, customerId, contact) =>
        updateCustomerContact.execute(actor, customerId, contact),
      startNewProject: (actor, customerId) => startNewProject.execute(actor, customerId),
      estimatorsOf: async (leadId) => {
        const lead = await leads.findById(leadId);
        return lead
          ? { userIds: lead.estimatorIds, leadId: lead.estimatorLeadId }
          : { userIds: [], leadId: null };
      },
      findFollowUpsDue: async ({ before, after, limit }) => {
        const { items } = await leads.list({ page: 1, pageSize: limit, followUpBefore: before });
        return items
          .filter((l) => l.nextFollowUpAt !== null && l.nextFollowUpAt > after)
          .map((l) => ({
            id: l.id,
            name: l.name,
            nextFollowUpAt: l.nextFollowUpAt!,
            nextAction: l.nextAction,
            assignedToId: l.assignedToId,
          }));
      },
      teamOf: async (leadId) => {
        const lead = await leads.findById(leadId);
        return lead
          ? [...new Set([...lead.estimatorIds, ...lead.members.map((m) => m.userId)])]
          : [];
      },
      findContactsByPhones: async (phones) => {
        if (phones.length === 0) return [];
        // A customer's login numbers are theirs too, though they are kept on the account.
        const accounts = await identity.getCustomerNumbers({ phones });
        const docs = await LeadModel.find({
          $or: [
            { customerId: { $in: accounts.map((a) => a.id) } },
            { phone: { $in: phones } },
            { altPhone: { $in: phones } },
            { 'otherPhones.phone': { $in: phones } },
          ],
        })
          .select('_id name phone altPhone otherPhones assignedToId estimatorIds members customerId')
          .lean();
        const ownerIds = [
          ...new Set(docs.flatMap((d) => (d.assignedToId ? [d.assignedToId.toString()] : []))),
        ];
        const names = new Map((await directory.find(ownerIds)).map((u) => [u.id, u.name]));
        const logins = await loginNumbers(docs);
        return docs.map((d) => {
          const owner = d.assignedToId ? d.assignedToId.toString() : null;
          return {
            id: d._id.toString(),
            name: d.name,
            phone: d.phone ?? '',
            altPhone: d.altPhone ?? null,
            otherPhones: [
              ...(d.otherPhones ?? []).map((p) => ({ label: p.label, phone: p.phone })),
              ...(logins.get(String(d.customerId)) ?? [])
                .filter((n) => n !== d.phone && n !== d.altPhone)
                .filter((n) => !(d.otherPhones ?? []).some((p) => p.phone === n))
                .map((phone) => ({ label: 'Login number', phone })),
            ],
            assignedToId: owner,
            assignedToName: owner ? (names.get(owner) ?? null) : null,
            teamIds: [
              ...(owner ? [owner] : []),
              ...(d.estimatorIds ?? []).map(String),
              ...(d.members ?? []).map((m) => String(m.userId)),
            ],
            customerId: d.customerId ? d.customerId.toString() : null,
          };
        });
      },
      findContactPhones: async ({ ownerId, ownedOnly }) => {
        if (typeof ownerId === 'string' && !isValidObjectId(ownerId)) return [];
        const query =
          ownerId !== undefined
            ? { assignedToId: ownerId }
            : ownedOnly
              ? { assignedToId: { $ne: null } }
              : {};
        const docs = await LeadModel.find(query)
          .select('phone altPhone otherPhones customerId')
          .lean();
        const phones = new Set<string>([...(await loginNumbers(docs)).values()].flat());
        for (const d of docs) {
          if (d.phone) phones.add(d.phone);
          if (d.altPhone) phones.add(d.altPhone);
          for (const p of d.otherPhones ?? []) phones.add(p.phone);
        }
        return [...phones];
      },
      listAccessibleIds: async (actor) => {
        if (actor.role === 'MEASUREMENT' || actor.role === 'DESIGNER') return [];
        const ids: string[] = [];
        const pageSize = 200;
        for (let page = 1; ; page++) {
          const res = await listLeads.execute(actor, { page, pageSize });
          for (const l of res.items) ids.push(l.lead.id);
          if (res.items.length === 0 || page * pageSize >= res.total) break;
        }
        return ids;
      },
      searchLeads: async (actor, query) => {
        if (actor.role === 'MEASUREMENT' || actor.role === 'DESIGNER') throw AppError.forbidden();
        const res = await listLeads.execute(actor, query);
        return { items: res.items.map(toLeadDto), total: res.total };
      },
      getLead: async (actor, leadId) => {
        if (actor.role === 'MEASUREMENT' || actor.role === 'DESIGNER') throw AppError.forbidden();
        return toLeadDto(await getLead.execute(actor, leadId));
      },
      createLead: (actor, body, opts) =>
        withOperationIdempotency('leads.createLead', actor.id, opts?.idempotencyKey, async () => {
          const created = await createLead.execute(actor, body);
          return toLeadDto(await getLead.execute(actor, created.id));
        }),
      updateLead: (actor, leadId, body, opts) =>
        withOperationIdempotency('leads.updateLead', actor.id, opts?.idempotencyKey, async () =>
          toLeadDto(await updateLead.execute(actor, leadId, body)),
        ),
      assignLead: (actor, leadId, body, opts) =>
        withOperationIdempotency('leads.assignLead', actor.id, opts?.idempotencyKey, async () =>
          toLeadDto(await assignLead.execute(actor, leadId, body)),
        ),
      changeLeadStatus: (actor, leadId, body, opts) => {
        if (actor.role === 'MEASUREMENT' || actor.role === 'DESIGNER') throw AppError.forbidden();
        return withOperationIdempotency(
          'leads.changeLeadStatus',
          actor.id,
          opts?.idempotencyKey,
          async () => toLeadDto(await changeStatus.execute(actor, leadId, body)),
        );
      },
      recordCall: (actor, leadId, body, opts) =>
        withOperationIdempotency('leads.recordCall', actor.id, opts?.idempotencyKey, async () =>
          toCallDto(await recordCall.execute(actor, leadId, body)),
        ),
      getLeadTimeline: async (actor, leadId) =>
        (await timeline.execute(actor, leadId)).map(toActivityDto),
    },
    buildRouter: () =>
      buildLeadsRouter({
        list: makeListLeadsController(listLeads),
        create: makeCreateLeadController(createLead, getLead),
        importLeads: makeImportLeadsController(importLeads),
        callStats: makeCallStatsController(callStats),
        get: makeGetLeadController(getLead),
        updateCoordinates: makeUpdateCoordinatesController(new UpdateLeadCoordinatesUseCase(access, leads)),
        update: makeUpdateLeadController(updateLead),
        assign: makeAssignLeadController(assignLead),
        poolAssign: makeBulkAssignController(bulkAssign),
        assignOptions: makeAssignOptionsController(bulkAssign),
        setEstimators: makeSetEstimatorsController(setEstimators),
        estimatorCandidates: makeEstimatorCandidatesController(
          new EstimatorCandidatesUseCase(directory, access),
        ),
        changeStatus: makeChangeStatusController(changeStatus),
        timeline: makeTimelineController(timeline),
        recordCall: makeRecordCallController(recordCall),
        listCalls: makeListCallsController(listCalls),
        signVisitMedia: makeSignVisitMediaUploadController(signVisitMedia),
        recordVisit: makeRecordVisitController(recordVisit, storage),
        listVisits: makeListVisitsController(listVisits, storage),
        signDesignMedia: makeSignLeadDesignUploadController(signDesignMedia),
        completeDesign: makeCompleteLeadDesignController(completeDesign, storage),
        setMeasurementDeleted: makeSetMeasurementDeletedController(new SetMeasurementDeletedUseCase(access, designs)),
        listDesigns: makeListLeadDesignsController(listDesigns, storage),
        addMember: makeAddMemberController(team),
        removeMember: makeRemoveMemberController(team),
        teamCandidates: makeTeamCandidatesController(team),
      }),
  };
}
