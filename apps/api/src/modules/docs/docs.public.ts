import type {
  CreateFolderBodyDto,
  DocFileDto,
  FolderDto,
  ListFilesQueryDto,
  RegisterFileBodyDto,
  RoleName,
  SaveFromPhotosBodyDto,
  SaveResultDto,
} from '@vastu/contracts';

import type { TodoFiles } from './application/usecases/todoFiles.usecase.js';

/** The only thing another module may import from `docs/`. */
export interface DocsPublicContract {
  listFolders(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
  ): Promise<FolderDto[]>;
  createFolder(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    body: CreateFolderBodyDto,
  ): Promise<FolderDto>;
  listFiles(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    query: ListFilesQueryDto,
  ): Promise<DocFileDto[]>;
  registerFile(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    body: RegisterFileBodyDto,
  ): Promise<DocFileDto>;
  saveFromPhotos(
    actor: { id: string; role: RoleName; isLead?: boolean },
    projectId: string,
    body: SaveFromPhotosBodyDto,
  ): Promise<SaveResultDto>;
  /** Mirrors the files on a to-do into Docs → To-dos. */
  syncTodoFiles(input: TodoFiles): Promise<void>;
  deleteFile(
    actor: { id: string; role: RoleName; isLead?: boolean },
    fileId: string,
  ): Promise<void>;
}
