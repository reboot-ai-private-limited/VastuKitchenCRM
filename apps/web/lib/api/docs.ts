'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddFromLeadBodyDto,
  LeadFileDto,
  CreateFolderBodyDto,
  DocFileDto,
  FolderDto,
  PostVisibility,
  RegisterFileBodyDto,
  SaveFromPhotosBodyDto,
  SaveResultDto,
  UpdateFileBodyDto,
  UpdateFolderBodyDto,
  UploadTicketDto,
} from '@vastu/contracts';
import { createContext, useContext } from 'react';
import { api } from './client';

/** True under a lead's Documents tab: the same screens and hooks, the lead's endpoints. */
export const LeadDocsContext = createContext(false);

function usePaths() {
  const lead = useContext(LeadDocsContext);
  return {
    owner: (id: string) => `/${lead ? 'leads' : 'projects'}/${id}`,
    folder: (id: string) => `/${lead ? 'lead-folders' : 'folders'}/${id}`,
    file: (id: string) => `/${lead ? 'lead-files' : 'files'}/${id}`,
  };
}

/** Customers get an empty folder list from the API; callers show the flat shared list instead. */
export function useFolders(projectId: string, enabled = true) {
  const paths = usePaths();
  return useQuery({
    queryKey: ['docs', 'folders', projectId],
    queryFn: ({ signal }) => api<FolderDto[]>(`${paths.owner(projectId)}/folders`, { signal }),
    enabled,
  });
}

export interface FileScope {
  /** A folder id, or 'root' for the top level. Omit for every file in the project. */
  folderId?: string | 'root';
  search?: string;
  /** Only files shared with the customer. */
  shared?: boolean;
}

export function useFiles(projectId: string, scope: FileScope) {
  const paths = usePaths();
  return useQuery({
    queryKey: [
      'docs',
      'files',
      projectId,
      scope.folderId ?? null,
      scope.search ?? '',
      scope.shared ?? false,
    ],
    queryFn: ({ signal }) =>
      api<DocFileDto[]>(`${paths.owner(projectId)}/files`, {
        query: {
          folderId: scope.folderId,
          search: scope.search,
          shared: scope.shared ? 'true' : undefined,
        },
        signal,
      }),
  });
}

function useRefresh(projectId: string) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['docs', 'folders', projectId] }),
      qc.invalidateQueries({ queryKey: ['docs', 'files', projectId] }),
      // Docs events show up in the team timeline.
      qc.invalidateQueries({ queryKey: ['projects', 'timeline', projectId] }),
    ]);
}

export function useCreateFolder(projectId: string) {
  const paths = usePaths();
  const refresh = useRefresh(projectId);
  return useMutation({
    mutationFn: (body: CreateFolderBodyDto) =>
      api<FolderDto>(`${paths.owner(projectId)}/folders`, { method: 'POST', body }),
    onSuccess: refresh,
  });
}

export function useUpdateFolder(projectId: string) {
  const paths = usePaths();
  const refresh = useRefresh(projectId);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateFolderBodyDto & { id: string }) =>
      api<FolderDto>(paths.folder(id), { method: 'PATCH', body }),
    onSuccess: refresh,
  });
}

export function useDeleteFolder(projectId: string) {
  const paths = usePaths();
  const refresh = useRefresh(projectId);
  return useMutation({
    mutationFn: (id: string) => api(paths.folder(id), { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

export function useUpdateFile(projectId: string) {
  const paths = usePaths();
  const refresh = useRefresh(projectId);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateFileBodyDto & { id: string }) =>
      api<DocFileDto>(paths.file(id), { method: 'PATCH', body }),
    onSuccess: refresh,
  });
}

export function useDeleteFile(projectId: string) {
  const paths = usePaths();
  const refresh = useRefresh(projectId);
  return useMutation({
    mutationFn: (id: string) => api(paths.file(id), { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

/** The ticket for a DOCUMENT (`auto/upload`), not the image ticket the feed uses. */
export function useSignDocUpload(projectId: string) {
  const paths = usePaths();
  return useMutation({
    mutationFn: () =>
      api<UploadTicketDto>(`${paths.owner(projectId)}/files/uploads/sign`, {
        method: 'POST',
        body: {},
      }),
  });
}

/** Registers a file that has just been uploaded. Registering twice returns the same document. */
export function useRegisterFile(projectId: string) {
  const paths = usePaths();
  const refresh = useRefresh(projectId);
  return useMutation({
    mutationFn: (body: Omit<RegisterFileBodyDto, 'visibility'> & { visibility: PostVisibility }) =>
      api<DocFileDto>(`${paths.owner(projectId)}/files`, { method: 'POST', body }),
    onSuccess: refresh,
  });
}

export function useSaveFromPhotos(projectId: string) {
  const refresh = useRefresh(projectId);
  return useMutation({
    mutationFn: (
      body: Omit<SaveFromPhotosBodyDto, 'visibility'> & { visibility: PostVisibility },
    ) => api<SaveResultDto>(`/projects/${projectId}/files/from-photos`, { method: 'POST', body }),
    onSuccess: refresh,
  });
}

/** What on the project's lead can be linked in. Refused (404) for someone who may not open the lead. */
export const useLeadFiles = (projectId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['docs', 'lead-files', projectId],
    queryFn: ({ signal }) => api<LeadFileDto[]>(`/projects/${projectId}/lead-files`, { signal }),
    enabled,
    retry: false,
  });

export function useAddFromLead(projectId: string) {
  const qc = useQueryClient();
  const refresh = useRefresh(projectId);
  return useMutation({
    mutationFn: (body: AddFromLeadBodyDto) =>
      api<{ added: number }>(`/projects/${projectId}/files/from-lead`, { method: 'POST', body }),
    onSuccess: () =>
      Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['docs', 'lead-files', projectId] })]),
  });
}
