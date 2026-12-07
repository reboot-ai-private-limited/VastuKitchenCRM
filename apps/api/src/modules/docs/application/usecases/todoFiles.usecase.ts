import { isAllowedFormat, isImageFormat, type DocFolder } from '../../domain/doc.entity.js';
import type { FileRepositoryPort, FolderRepositoryPort } from '../../domain/ports.js';

export const TODO_FOLDER = 'To-dos';

export interface TodoFiles {
  projectId: string;
  todoId: string;
  title: string;
  tag: 'PRODUCTION' | 'EXTRA' | null;
  restricted: boolean;
  add: boolean;
  byId: string;
  files: Array<{ publicId: string; fileName: string; resourceType: 'image' | 'raw' }>;
}

/**
 * Keeps Docs → To-dos → <to-do> matching what the to-do holds. Nothing is copied: a document points
 * at the same stored file. Voice notes and videos stay on the to-do only.
 */
export class SyncTodoFilesUseCase {
  constructor(
    private readonly files: FileRepositoryPort,
    private readonly folders: FolderRepositoryPort,
  ) {}

  async execute(input: TodoFiles): Promise<void> {
    const mine = (
      await this.files.list({ projectId: input.projectId, visibilities: ['TEAM', 'CLIENT'] })
    ).filter((f) => f.todoId === input.todoId);
    const holds = new Set(input.files.map((f) => f.publicId));
    for (const file of mine) if (!holds.has(file.publicId)) await this.files.softDelete(file.id);

    if (!input.add) return;
    const have = new Set(mine.map((f) => f.publicId));
    const fresh = input.files
      .map((f) => ({ ...f, format: f.fileName.split('.').pop()?.toLowerCase() ?? '' }))
      .filter((f) => !have.has(f.publicId) && isAllowedFormat(f.format));
    if (fresh.length === 0) return;

    const root = await this.folder(input, null, TODO_FOLDER, null, false);
    const folder = await this.folder(input, root.id, input.title, input.tag, input.restricted);
    for (const f of fresh) {
      await this.files.createIfNew({
        projectId: input.projectId,
        folderId: folder.id,
        name: f.fileName,
        originalName: f.fileName,
        publicId: f.publicId,
        kind: isImageFormat(f.format) ? 'IMAGE' : 'FILE',
        resourceType: f.resourceType,
        format: f.format,
        bytes: null,
        visibility: 'TEAM',
        uploadedById: input.byId,
        todoId: input.todoId,
        restricted: input.restricted,
      });
    }
  }

  private async folder(
    input: TodoFiles,
    parentId: string | null,
    title: string,
    tag: TodoFiles['tag'],
    restricted: boolean,
  ): Promise<DocFolder> {
    // A restricted folder never shares a name with an open one.
    const name = (restricted ? `${title} (restricted)` : title).slice(0, 80);
    const found = (await this.folders.listByProject(input.projectId)).find(
      (f) => f.parentId === parentId && f.name.toLowerCase() === name.trim().toLowerCase(),
    );
    return (
      found ??
      this.folders.create({
        projectId: input.projectId,
        parentId,
        name,
        createdById: input.byId,
        tag,
        restricted,
      })
    );
  }
}
