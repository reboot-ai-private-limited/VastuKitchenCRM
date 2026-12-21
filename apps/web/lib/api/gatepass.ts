'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateGatePassBodyDto,
  GatePassDto,
  GatePassReadyDto,
  GatePassStatus,
  ProjectGatePassDto,
} from '@vastu/contracts';
import { useAuth } from '@/lib/auth';
import { useMyPermissions } from './access';
import { api } from './client';

/** May this person see gate passes, or also make and close them? Cosmetic: the API checks the same. */
export function useMayUseGatePass(need: 'VIEW' | 'EDIT' = 'VIEW'): boolean {
  const { user } = useAuth();
  const perms = useMyPermissions();
  if (!user || user.role === 'CUSTOMER') return false;
  if (user.role === 'ADMIN') return true;
  if (user.role === 'FACTORY' && !user.isLead) return false;
  const level = perms.data?.gatePass.level ?? 'NONE';
  return need === 'EDIT' ? level === 'EDIT' : level !== 'NONE';
}

export const useGatePasses = (status: GatePassStatus | undefined) =>
  useQuery({
    queryKey: ['gate-passes', 'list', status ?? 'ALL'],
    queryFn: ({ signal }) => api<GatePassDto[]>('/gate-passes', { query: { status }, signal }),
  });

export const useGatePassReady = () =>
  useQuery({
    queryKey: ['gate-passes', 'ready'],
    queryFn: ({ signal }) => api<GatePassReadyDto[]>('/gate-passes/ready', { signal }),
  });

export const useProjectGatePass = (projectId: string) =>
  useQuery({
    queryKey: ['gate-passes', 'project', projectId],
    queryFn: ({ signal }) =>
      api<ProjectGatePassDto>(`/projects/${projectId}/gate-pass`, { signal }),
  });

/** A pass changes the passes and adds a line to the project chat: refresh both. */
function useGateMutation<T>(run: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => {
      for (const key of [['gate-passes'], ['todos'], ['projects']])
        void qc.invalidateQueries({ queryKey: key });
    },
  });
}

export const useCreateGatePass = (projectId: string) =>
  useGateMutation((body: CreateGatePassBodyDto) =>
    api<GatePassDto>(`/projects/${projectId}/gate-passes`, { method: 'POST', body }),
  );

export const useGoneOut = () =>
  useGateMutation((id: string) =>
    api<GatePassDto>(`/gate-passes/${id}/gone-out`, { method: 'POST' }),
  );

export const useCancelGatePass = () =>
  useGateMutation((v: { id: string; reason: string }) =>
    api<GatePassDto>(`/gate-passes/${v.id}/cancel`, { method: 'POST', body: { reason: v.reason } }),
  );
