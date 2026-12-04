import type { Router } from 'express';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { NotificationsPublicContract } from '@/modules/notifications/notifications.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { EventBus } from '@/shared/events/appEvents.js';
import { withOperationIdempotency } from '@/shared/idempotency/operationIdempotency.js';
import { buildComplaintRagDoc } from '@/shared/rag/ragDocuments.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { ComplaintAccess } from './application/services/complaintAccess.js';
import { ComplaintAlerts } from './application/services/complaintAlerts.js';
import { ComplaintViewBuilder } from './application/services/complaintViews.js';
import {
  AddComplaintCommentUseCase,
  AssignComplaintUseCase,
  CloseComplaintUseCase,
  CountComplaintsUseCase,
  DeleteComplaintCommentUseCase,
  FindStaleComplaintsUseCase,
  GetComplaintUseCase,
  ListComplaintsUseCase,
  RaiseComplaintUseCase,
  RaiseRules,
  ReopenComplaintUseCase,
  ResolveComplaintUseCase,
  SignCommentUploadUseCase,
  SignRaiseUploadUseCase,
  SignResolveUploadUseCase,
} from './application/usecases/complaints.usecases.js';
import {
  IdentityUserDirectory,
  NotificationsAlertSender,
  ProjectsGateway,
} from './infrastructure/gateways.adapter.js';
import { MongoComplaintRepository } from './infrastructure/mongoComplaint.adapter.js';
import * as c from './interface/complaints.controller.js';
import { toComplaintDto } from './interface/complaints.mapper.js';
import { buildComplaintsRouter } from './interface/complaints.route.js';
import type { ComplaintsPublicContract } from './complaints.public.js';

export interface ComplaintsContainer {
  contract: ComplaintsPublicContract;
  /** Mounted at `/api/complaints`. */
  buildRouter: () => Router;
}

export interface ComplaintsDeps {
  /** Other modules' public contracts: the only ways complaints reaches them. */
  projects: ProjectsPublicContract;
  identity: IdentityPublicContract;
  notifications: NotificationsPublicContract;
  storage: StoragePort;
  events?: EventBus;
}

export function buildComplaintsContainer(deps: ComplaintsDeps): ComplaintsContainer {
  // 1. Adapters
  const rawComplaints = new MongoComplaintRepository();
  const projects = new ProjectsGateway(deps.projects);
  const directory = new IdentityUserDirectory(deps.identity);
  const sender = new NotificationsAlertSender(deps.notifications);

  const emitComplaintRag = async (c: Awaited<ReturnType<typeof rawComplaints.findById>>) => {
    if (!c || !deps.events) return;
    const [proj] = await projects.names([c.projectId]);
    deps.events.emit(
      'rag.documentChanged',
      buildComplaintRagDoc({
        id: c.id,
        projectId: c.projectId,
        projectName: proj?.name ?? null,
        status: c.status,
        description: c.description,
        resolutionNote: c.resolutionNote,
        comments: c.comments.map((cm) => cm.text ?? '').filter(Boolean),
      }),
    );
  };

  const complaints: typeof rawComplaints = {
    create: async (input) => {
      const created = await rawComplaints.create(input);
      void emitComplaintRag(created);
      return created;
    },
    findById: (id) => rawComplaints.findById(id),
    list: (filter, page) => rawComplaints.list(filter, page),
    counts: (filter) => rawComplaints.counts(filter),
    transition: async (id, tr) => {
      const updated = await rawComplaints.transition(id, tr);
      if (updated) void emitComplaintRag(updated);
      return updated;
    },
    addComment: async (id, comment) => {
      const updated = await rawComplaints.addComment(id, comment);
      if (updated) void emitComplaintRag(updated);
      return updated;
    },
    removeComment: async (id, commentId) => {
      const updated = await rawComplaints.removeComment(id, commentId);
      if (updated) void emitComplaintRag(updated);
      return updated;
    },
    findStale: (before, limit) => rawComplaints.findStale(before, limit),
  };

  // 2. Services and use cases, depending only on ports
  const access = new ComplaintAccess(complaints);
  const alerts = new ComplaintAlerts(sender, directory);
  const views = new ComplaintViewBuilder(directory, projects, deps.storage, access);
  const rules = new RaiseRules(projects, access);
  const stale = new FindStaleComplaintsUseCase(complaints);
  const now = () => new Date();
  const raise = new RaiseComplaintUseCase(
    rules,
    complaints,
    projects,
    directory,
    deps.storage,
    alerts,
    views,
    now,
  );
  const list = new ListComplaintsUseCase(access, complaints, views);
  const get = new GetComplaintUseCase(access, views);
  const assign = new AssignComplaintUseCase(
    access,
    complaints,
    projects,
    directory,
    views,
    alerts,
    now,
  );
  const resolve = new ResolveComplaintUseCase(
    access,
    complaints,
    projects,
    directory,
    views,
    deps.storage,
    alerts,
    now,
  );
  const reopen = new ReopenComplaintUseCase(
    access,
    complaints,
    projects,
    directory,
    views,
    alerts,
    now,
  );
  const close = new CloseComplaintUseCase(
    access,
    complaints,
    projects,
    directory,
    views,
    alerts,
    now,
  );
  const addComment = new AddComplaintCommentUseCase(
    access,
    complaints,
    projects,
    directory,
    deps.storage,
    alerts,
    views,
    now,
  );

  return {
    contract: {
      countByStatus: () => complaints.counts({}),
      listAccessibleIds: async (actor) => {
        if (access.seesAll(actor)) return 'ALL';
        const ids: string[] = [];
        const pageSize = 200;
        for (let page = 1; ; page++) {
          const res = await complaints.list({ involving: actor.id }, { page, pageSize });
          for (const item of res.items) ids.push(item.id);
          if (res.items.length === 0 || page * pageSize >= res.total) break;
        }
        return ids;
      },
      async findStale({ before, limit }) {
        const found = await stale.execute(before, limit);
        const names = new Map(
          (await projects.names([...new Set(found.map((x) => x.projectId))])).map((p) => [
            p.id,
            p.name,
          ]),
        );
        return found.map((x) => ({
          id: x.id,
          projectId: x.projectId,
          projectName: names.get(x.projectId) ?? 'Project',
          description: x.description,
          assignedToId: x.assignedToId,
          reopenCount: x.reopenCount,
          activeSince: x.activeSince,
        }));
      },
      listComplaints: async (actor, query) => {
        const page = await list.execute(actor, query);
        return { ...page, items: page.items.map(toComplaintDto) };
      },
      getComplaint: async (actor, id) => toComplaintDto(await get.execute(actor, id)),
      raiseComplaint: (actor, body, opts) =>
        withOperationIdempotency(
          'complaints.raiseComplaint',
          actor.id,
          opts?.idempotencyKey,
          async () => toComplaintDto(await raise.execute(actor, body)),
        ),
      assignComplaint: (actor, id, body, opts) =>
        withOperationIdempotency(
          'complaints.assignComplaint',
          actor.id,
          opts?.idempotencyKey,
          async () => toComplaintDto(await assign.execute(actor, id, body)),
        ),
      resolveComplaint: (actor, id, body, opts) =>
        withOperationIdempotency(
          'complaints.resolveComplaint',
          actor.id,
          opts?.idempotencyKey,
          async () => toComplaintDto(await resolve.execute(actor, id, body)),
        ),
      reopenComplaint: (actor, id, body, opts) =>
        withOperationIdempotency(
          'complaints.reopenComplaint',
          actor.id,
          opts?.idempotencyKey,
          async () => toComplaintDto(await reopen.execute(actor, id, body)),
        ),
      closeComplaint: (actor, id, body, opts) =>
        withOperationIdempotency(
          'complaints.closeComplaint',
          actor.id,
          opts?.idempotencyKey,
          async () => toComplaintDto(await close.execute(actor, id, body)),
        ),
      addComment: async (actor, id, body) =>
        toComplaintDto(await addComment.execute(actor, id, body)),
    },
    buildRouter: () =>
      buildComplaintsRouter({
        signRaise: c.makeSignRaise(new SignRaiseUploadUseCase(rules, deps.storage)),
        signResolve: c.makeSignResolve(new SignResolveUploadUseCase(access, deps.storage)),
        signComment: c.makeSignComment(new SignCommentUploadUseCase(access, deps.storage)),
        raise: c.makeRaise(raise),
        list: c.makeList(list),
        counts: c.makeCounts(new CountComplaintsUseCase(access, complaints)),
        get: c.makeGet(get),
        assign: c.makeAssign(assign),
        resolve: c.makeResolve(resolve),
        reopen: c.makeReopen(reopen),
        close: c.makeClose(close),
        addComment: c.makeAddComment(addComment),
        deleteComment: c.makeDeleteComment(
          new DeleteComplaintCommentUseCase(access, complaints, views),
        ),
      }),
  };
}
