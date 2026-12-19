'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateProjectTypeBodyDto,
  ProjectTypeDto,
  UpdateProjectTypeBodyDto,
} from '@vastu/contracts';
import { api } from './client';

/** Kitchen, wardrobe, TV unit …: each has its own master to-do list. Any staff member may read them. */
export const useProjectTypes = (enabled = true) =>
  useQuery({
    queryKey: ['project-types'],
    queryFn: ({ signal }) => api<ProjectTypeDto[]>('/project-types', { signal }),
    enabled,
    staleTime: 60_000,
  });

export function useCreateProjectType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProjectTypeBodyDto) =>
      api<ProjectTypeDto>('/project-types', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project-types'] }),
  });
}

export function useUpdateProjectType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; body: UpdateProjectTypeBodyDto }) =>
      api<ProjectTypeDto>(`/project-types/${v.id}`, { method: 'PATCH', body: v.body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project-types'] }),
  });
}
