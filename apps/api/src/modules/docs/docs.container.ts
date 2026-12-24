import type { Router } from 'express';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { NotificationsPublicContract } from '@/modules/notifications/notifications.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { EventBus } from '@/shared/events/appEvents.js';
import { buildDocActivityRagDoc } from '@/shared/rag/ragDocuments.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { DocAlerts } from './application/services/docAlerts.js';
import { DocViewBuilder } from './application/services/docViews.js';
import { DocsAccessService } from './application/services/docsAccess.js';
import {
  CreateFolderUseCase,
  DeleteFolderUseCase,
  ListFoldersUseCase,
  UpdateFolderUseCase,
} from './application/usecases/folders.usecases.js';
import {
  DeleteFileUseCase,
  GetFileUseCase,
  ListFilesUseCase,
  RegisterFileUseCase,
  SaveFromPhotosUseCase,
  SignFileUploadUseCase,
  UpdateFileUseCase,
} from './application/usecases/files.usecases.js';
import type { FileRepositoryPort } from './domain/ports.js';
import { SyncTodoFilesUseCase } from './application/usecases/todoFiles.usecase.js';
import {
  IdentityUserDirectory,
  LeadAsProjectGateway,
  NotificationsAlertSender,
  ProjectsGateway,
  SettingsGateway,
} from './infrastructure/gateways.adapter.js';
import { MongoFileRepository, MongoFolderRepository } from './infrastructure/mongoDoc.adapters.js';
import * as c from './interface/docs.controller.js';
import { toFileDto, toFolderDto } from './interface/docs.mapper.js';
import { buildDocsRouter } from './interface/docs.route.js';
import { buildLeadDocsRouter } from './interface/leadDocs.route.js';
import { LeadDocFileModel, LeadDocFolderModel } from './infrastructure/doc.schemas.js';
import { LeadFilesUseCases } from './application/usecases/leadFiles.usecases.js';
import { leadDocsFolder } from '@/shared/storage/folders.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { DocsPublicContract } from './docs.public.js';

export interface DocsContainer {
  contract: DocsPublicContract;
  /** Mounted at `/api`: the router's paths are complete. Authenticates per route; mount it last. */
  buildRouter: () => Router;
}

export interface DocsDeps {
  /** Other modules' public contracts: the only ways docs reaches them. */
  projects: ProjectsPublicContract;
  identity: IdentityPublicContract;
  notifications: NotificationsPublicContract;
  settings: SettingsPublicContract;
  storage: StoragePort;
  events?: EventBus;
  audit: AuditPublicContract;
  /** For lead documents and linking them into a project. */
  leads: LeadsPublicContract;
}

export function buildDocsContainer(deps: DocsDeps): DocsContainer {
  // 1. Adapters
  const folders = new MongoFolderRepository();
  const rawFiles = new MongoFileRepository();
  const projects = new ProjectsGateway(deps.projects);
  const directory = new IdentityUserDirectory(deps.identity);
  const settings = new SettingsGateway(deps.settings);
  const sender = new NotificationsAlertSender(deps.notifications);

  const emitDocRag = async (file: Awaited<ReturnType<typeof rawFiles.findById>>) => {
    if (!file || !deps.events || file.restricted) return;
    const [projNames, folder] = await Promise.all([
      deps.projects.getProjectNames([file.projectId]),
      file.folderId ? folders.findById(file.folderId) : Promise.resolve(null),
    ]);
    deps.events.emit(
      'rag.documentChanged',
      buildDocActivityRagDoc({
        id: file.id,
        projectId: file.projectId,
        projectName: projNames[0]?.name ?? null,
        folderName: folder?.name ?? null,
        name: file.name,
        originalName: file.originalName,
        kind: file.kind,
        format: file.format,
        visibility: file.visibility,
      }),
    );
  };

  const files: FileRepositoryPort = {
    createIfNew: async (input) => {
      const res = await rawFiles.createIfNew(input);
      if (res.created) void emitDocRag(res.file);
      return res;
    },
    findById: (id) => rawFiles.findById(id),
    update: async (id, patch) => {
      const updated = await rawFiles.update(id, patch);
      if (updated) void emitDocRag(updated);
      return updated;
    },
    softDelete: async (id) => {
      const deleted = await rawFiles.softDelete(id);
      if (deleted) {
        deps.events?.emit('rag.documentDeleted', { sourceType: 'DOC_ACTIVITY', entityId: id });
      }
      return deleted;
    },
    list: (f) => rawFiles.list(f),
    countByFolder: (projectId) => rawFiles.countByFolder(projectId),
    hasFilesIn: (folderId) => rawFiles.hasFilesIn(folderId),
  };

  // 2. Services and use cases, depending only on ports
  const access = new DocsAccessService(folders, files, projects);
  const alerts = new DocAlerts(sender, directory);
  const views = new DocViewBuilder(directory, deps.storage);
  const listFolders = new ListFoldersUseCase(access, folders, files);
  const createFolder = new CreateFolderUseCase(access, folders);
  const listFiles = new ListFilesUseCase(access, files, views);
  const registerFile = new RegisterFileUseCase(
    access,
    files,
    folders,
    projects,
    directory,
    deps.storage,
    settings,
    alerts,
    views,
  );
  const saveFromPhotos = new SaveFromPhotosUseCase(
    access,
    files,
    folders,
    projects,
    deps.storage,
    views,
  );
  const deleteFile = new DeleteFileUseCase(access, files, deps.audit);

  // 3. A lead's documents: the same use cases over their own collections.
  const leadGateway = new LeadAsProjectGateway(deps.leads);
  const leadFolders = new MongoFolderRepository(LeadDocFolderModel);
  const leadFiles = new MongoFileRepository(LeadDocFileModel);
  const leadAccess = new DocsAccessService(leadFolders, leadFiles, leadGateway);
  const quiet = new DocAlerts({ send: async () => {} }, directory);
  const leadHandlers = {
    sign: c.makeSign(new SignFileUploadUseCase(leadAccess, deps.storage, leadDocsFolder)),
    listFolders: c.makeListFolders(new ListFoldersUseCase(leadAccess, leadFolders, leadFiles)),
    createFolder: c.makeCreateFolder(new CreateFolderUseCase(leadAccess, leadFolders)),
    updateFolder: c.makeUpdateFolder(
      new UpdateFolderUseCase(leadAccess, leadFolders, leadFiles),
    ),
    deleteFolder: c.makeDeleteFolder(
      new DeleteFolderUseCase(leadAccess, leadFolders, leadFiles, deps.audit),
    ),
    listFiles: c.makeListFiles(new ListFilesUseCase(leadAccess, leadFiles, views)),
    registerFile: c.makeRegisterFile(
      new RegisterFileUseCase(
        leadAccess,
        leadFiles,
        leadFolders,
        leadGateway,
        directory,
        deps.storage,
        settings,
        quiet,
        views,
        leadDocsFolder,
      ),
    ),
    updateFile: c.makeUpdateFile(
      new UpdateFileUseCase(leadAccess, leadFiles, leadFolders, leadGateway, quiet, views),
    ),
    deleteFile: c.makeDeleteFile(new DeleteFileUseCase(leadAccess, leadFiles, deps.audit)),
  };
  const fromLead = new LeadFilesUseCases(
    access,
    files,
    folders,
    leadFiles,
    {
      leadOf: async (projectId) => {
        const project = await deps.projects.getProjectBasics(projectId);
        if (project?.leadId) return project.leadId;
        if (!project) return null;
        return (await deps.leads.findCustomerLeads([project.customerId]))[0]?.id ?? null;
      },
      assertMayOpen: async (actor, leadId) => {
        await deps.leads.getLeadForProposal(actor, leadId);
      },
      workFiles: (leadId) => deps.leads.workFilesOfLead(leadId),
    },
    projects,
    deps.storage,
  );

  return {
    contract: {
      listFolders: async (actor, projectId) =>
        (await listFolders.execute(actor, projectId)).map(toFolderDto),
      createFolder: async (actor, projectId, body) =>
        toFolderDto(await createFolder.execute(actor, projectId, body)),
      listFiles: async (actor, projectId, query) =>
        (await listFiles.execute(actor, projectId, query)).map(toFileDto),
      registerFile: async (actor, projectId, body) =>
        toFileDto(await registerFile.execute(actor, projectId, body)),
      saveFromPhotos: async (actor, projectId, body) =>
        (await saveFromPhotos.execute(actor, projectId, body)).map((r) => ({
          file: toFileDto(r.view),
          created: r.created,
        })),
      deleteFile: (actor, fileId) => deleteFile.execute(actor, fileId),
      syncTodoFiles: (input) => new SyncTodoFilesUseCase(files, folders).execute(input),
    },
    buildRouter: () => {
      const router = buildDocsRouter({
        sign: c.makeSign(new SignFileUploadUseCase(access, deps.storage)),
        listFolders: c.makeListFolders(listFolders),
        createFolder: c.makeCreateFolder(createFolder),
        updateFolder: c.makeUpdateFolder(new UpdateFolderUseCase(access, folders, files)),
        deleteFolder: c.makeDeleteFolder(new DeleteFolderUseCase(access, folders, files, deps.audit)),
        listFiles: c.makeListFiles(listFiles),
        registerFile: c.makeRegisterFile(registerFile),
        saveFromPhotos: c.makeSaveFromPhotos(saveFromPhotos),
        getFile: c.makeGetFile(new GetFileUseCase(access, views)),
        updateFile: c.makeUpdateFile(
          new UpdateFileUseCase(access, files, folders, projects, alerts, views),
        ),
        deleteFile: c.makeDeleteFile(deleteFile),
      });
      router.use(buildLeadDocsRouter(leadHandlers, fromLead));
      return router;
    },
  };
}
