'use client';

import type { Section } from '@vastu/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccessMatrixDto, PermissionMatrix, PermissionRow } from '@vastu/contracts';
import { useAuth } from '@/lib/auth';
import { api } from './client';

/** What the signed-in person may open (their row of the roles & permissions matrix). */
export function useMyPermissions() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['access', 'me', user?.id, user?.role],
    queryFn: ({ signal }) => api<PermissionRow>('/access/me', { signal }),
    enabled: !!user && user.role !== 'CUSTOMER',
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
}

/** May the signed-in person open `section`? False while their permissions are still loading. */
export function useCanOpen(section: Section): boolean {
  const { user } = useAuth();
  const perms = useMyPermissions();
  return user?.role === 'ADMIN' || (perms.data?.[section]?.level ?? 'NONE') !== 'NONE';
}

/** May they change things in `section`? */
export function useCanEdit(section: Section): boolean {
  const { user } = useAuth();
  const perms = useMyPermissions();
  return user?.role === 'ADMIN' || perms.data?.[section]?.level === 'EDIT';
}

export const useAccessMatrix = () =>
  useQuery({
    queryKey: ['access', 'matrix'],
    queryFn: ({ signal }) => api<AccessMatrixDto>('/access/matrix', { signal }),
  });

function useRefresh() {
  const qc = useQueryClient();
  return (data: AccessMatrixDto) => {
    qc.setQueryData(['access', 'matrix'], data);
    void qc.invalidateQueries({ queryKey: ['access', 'me'] });
  };
}

export function useSaveMatrix() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (matrix: PermissionMatrix) =>
      api<AccessMatrixDto>('/access/matrix', { method: 'PUT', body: { matrix } }),
    onSuccess: refresh,
  });
}

export function useResetMatrix() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => api<AccessMatrixDto>('/access/matrix/reset', { method: 'POST' }),
    onSuccess: refresh,
  });
}
