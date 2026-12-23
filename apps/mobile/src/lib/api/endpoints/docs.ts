import type {
  AddFromLeadBodyDto,
  CreateFolderBodyDto,
  DocFileDto,
  FolderDto,
  LeadFileDto,
  RegisterFileBodyDto,
  SaveFromPhotosBodyDto,
  SaveResultDto,
  UpdateFileBodyDto,
  UpdateFolderBodyDto,
  UploadTicketDto,
} from '@vastu/contracts';
import { request } from '@/lib/api/client';

export type ProjectFilesQuery = {
  shared?: boolean;
  folderId?: string;
  search?: string;
};

function qs(params: Record<string, string | boolean | undefined>) {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

/** `projects` or `leads`: the same calls serve a lead's own documents, where the id is the lead's. */
type Scope = 'projects' | 'leads';
const owner = (scope: Scope, id: string) => `/${scope}/${encodeURIComponent(id)}`;
const folderPath = (scope: Scope, id: string) =>
  `/${scope === 'leads' ? 'lead-folders' : 'folders'}/${encodeURIComponent(id)}`;
const filePath = (scope: Scope, id: string) =>
  `/${scope === 'leads' ? 'lead-files' : 'files'}/${encodeURIComponent(id)}`;

export const listProjectFolders = (projectId: string, signal?: AbortSignal, scope: Scope = 'projects') =>
  request<FolderDto[]>('GET', `${owner(scope, projectId)}/folders`, undefined, { signal });

export const createProjectFolder = (projectId: string, body: CreateFolderBodyDto, scope: Scope = 'projects') =>
  request<FolderDto>('POST', `${owner(scope, projectId)}/folders`, body);

export const updateFolder = (folderId: string, body: UpdateFolderBodyDto, scope: Scope = 'projects') =>
  request<FolderDto>('PATCH', folderPath(scope, folderId), body);

export const deleteFolder = (folderId: string, scope: Scope = 'projects') =>
  request<unknown>('DELETE', folderPath(scope, folderId));

export const listProjectFiles = (
  projectId: string,
  q: ProjectFilesQuery = {},
  signal?: AbortSignal,
  scope: Scope = 'projects',
) =>
  request<DocFileDto[]>(
    'GET',
    `${owner(scope, projectId)}/files${qs({
      shared: q.shared === undefined ? undefined : String(q.shared),
      folderId: q.folderId,
      search: q.search,
    })}`,
    undefined,
    { signal },
  );

export const updateFile = (fileId: string, body: UpdateFileBodyDto, scope: Scope = 'projects') =>
  request<DocFileDto>('PATCH', filePath(scope, fileId), body);

export const deleteFile = (fileId: string, scope: Scope = 'projects') =>
  request<unknown>('DELETE', filePath(scope, fileId));

/** A one-time signed ticket for uploading a document (any allowed file type). */
export const signFileUpload = (projectId: string, scope: Scope = 'projects') =>
  request<UploadTicketDto>('POST', `${owner(scope, projectId)}/files/uploads/sign`, {});

/** Registers a file the phone has just uploaded, so it shows up in Docs. */
export const registerProjectFile = (projectId: string, body: RegisterFileBodyDto, scope: Scope = 'projects') =>
  request<DocFileDto>('POST', `${owner(scope, projectId)}/files`, body);

/** Files on the project's lead that can be linked into its Docs. Refused for someone who may not open the lead. */
export const listLeadFilesForProject = (projectId: string, signal?: AbortSignal) =>
  request<LeadFileDto[]>('GET', `/projects/${encodeURIComponent(projectId)}/lead-files`, undefined, { signal });

export const addFilesFromLead = (projectId: string, body: AddFromLeadBodyDto) =>
  request<{ added: number }>('POST', `/projects/${encodeURIComponent(projectId)}/files/from-lead`, body);

/** "Save to Docs": photos already in a post. Nothing is uploaded again; saving twice returns the same file. */
export const saveFromPhotos = (
  projectId: string,
  body: Omit<SaveFromPhotosBodyDto, 'visibility'> & { visibility: 'TEAM' | 'CLIENT' },
) =>
  request<SaveResultDto>('POST', `/projects/${encodeURIComponent(projectId)}/files/from-photos`, body);
