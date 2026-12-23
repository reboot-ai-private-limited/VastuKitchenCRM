import type { AddFromLeadBodyDto, LeadFileDto } from '@vastu/contracts';
import { hidesMoney } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { resourceTypeOf, type NewDocFile } from '../../domain/doc.entity.js';
import type {
  ActorRef,
  FileRepositoryPort,
  FolderRepositoryPort,
  ProjectsGatewayPort,
} from '../../domain/ports.js';
import type { DocsAccessService } from '../services/docsAccess.js';

type Stored = Pick<
  NewDocFile,
  'publicId' | 'name' | 'kind' | 'resourceType' | 'format' | 'bytes' | 'restricted'
> & { source: LeadFileDto['source'] };

export interface LeadFilesSource {
  /** The lead behind the project (its own, else its customer's), or null. */
  leadOf(projectId: string): Promise<string | null>;
  /** NOT FOUND unless `actor` may open the lead. */
  assertMayOpen(actor: ActorRef, leadId: string): Promise<void>;
  workFiles(leadId: string): Promise<
    Array<{
      kind: 'MEASUREMENT' | 'DESIGN' | 'ESTIMATE';
      publicId: string;
      fileName: string;
      mediaKind: 'IMAGE' | 'VIDEO' | 'FILE';
      resourceType: 'image' | 'raw';
      format: string | null;
      bytes: number | null;
    }>
  >;
}

const extensionOf = (name: string): string | null =>
  /\.([a-z0-9]{1,10})$/i.exec(name)?.[1]?.toLowerCase() ?? null;

/**
 * Links files from the lead into the project's Docs. Nothing is uploaded or copied: the project
 * document points at the same stored file, so deleting either one leaves the other.
 */
export class LeadFilesUseCases {
  constructor(
    private readonly access: DocsAccessService,
    private readonly files: FileRepositoryPort,
    private readonly folders: FolderRepositoryPort,
    private readonly leadDocs: FileRepositoryPort,
    private readonly source: LeadFilesSource,
    private readonly projects: ProjectsGatewayPort,
    private readonly storage: StoragePort,
  ) {}

  async list(actor: ActorRef, projectId: string): Promise<LeadFileDto[]> {
    const { found, existing } = await this.gather(actor, projectId);
    return found.map((f) => {
      const urls = this.storage.fileUrls(f.publicId, f.kind, {
        resourceType: resourceTypeOf(f),
        format: f.format,
      });
      return {
        publicId: f.publicId,
        name: f.name,
        source: f.source,
        format: f.format,
        bytes: f.bytes,
        url: urls.url,
        thumbUrl: urls.thumbUrl,
        added: existing.has(f.publicId),
      };
    });
  }

  /** Returns how many were newly added. */
  async add(actor: ActorRef, projectId: string, input: AddFromLeadBodyDto): Promise<number> {
    const { found } = await this.gather(actor, projectId);
    const byId = new Map(found.map((f) => [f.publicId, f]));
    const wanted = [...new Set(input.publicIds)].map((id) => {
      const file = byId.get(id);
      if (!file)
        throw AppError.badRequest('That file is not on this project’s lead.', [
          { path: ['publicIds'], message: 'Not a file of the lead' },
        ]);
      return file;
    });

    let folderName: string | null = null;
    if (input.folderId) {
      const folder = await this.folders.findById(input.folderId);
      if (!folder || folder.projectId !== projectId)
        throw AppError.badRequest('Choose a folder of this project.');
      folderName = folder.name;
    }

    const made: string[] = [];
    for (const file of wanted) {
      const res = await this.files.createIfNew({
        ...file,
        projectId,
        folderId: input.folderId ?? null,
        originalName: file.name,
        visibility: 'TEAM',
        uploadedById: actor.id,
      });
      if (res.created) made.push(res.file.name);
    }
    if (made.length > 0) {
      await this.projects.recordActivity(projectId, {
        type: 'FILES_SAVED',
        actorId: actor.id,
        data: { count: made.length, folderName, names: made.slice(0, 3) },
      });
    }
    return made.length;
  }

  private async gather(
    actor: ActorRef,
    projectId: string,
  ): Promise<{ found: Stored[]; existing: Set<string> }> {
    const { viewer } = await this.access.forProject(projectId, actor);
    this.access.assertStaff(viewer);
    const leadId = await this.source.leadOf(projectId);
    if (!leadId) return { found: [], existing: new Set() };
    await this.source.assertMayOpen(actor, leadId);

    const [docs, work, inProject] = await Promise.all([
      this.leadDocs.list({ projectId: leadId, visibilities: ['CLIENT', 'TEAM'] }),
      this.source.workFiles(leadId),
      this.files.list({ projectId, visibilities: ['CLIENT', 'TEAM'] }),
    ]);
    const all: Stored[] = [
      ...docs.map((f) => ({
        source: 'DOCUMENT' as const,
        publicId: f.publicId,
        name: f.name,
        kind: f.kind,
        resourceType: f.resourceType,
        format: f.format,
        bytes: f.bytes,
        restricted: false,
      })),
      ...work.map((f) => ({
        source: f.kind,
        publicId: f.publicId,
        name: f.fileName,
        kind: f.mediaKind === 'IMAGE' ? ('IMAGE' as const) : ('FILE' as const),
        resourceType: f.resourceType,
        format: f.format ?? extensionOf(f.fileName),
        bytes: f.bytes,
        // An estimate carries prices: people who may not see money do not get it in the project.
        restricted: f.kind === 'ESTIMATE',
      })),
    ];
    const money = !hidesMoney(actor.role);
    return {
      found: all.filter((f) => money || !f.restricted),
      existing: new Set(inProject.map((f) => f.publicId)),
    };
  }
}
