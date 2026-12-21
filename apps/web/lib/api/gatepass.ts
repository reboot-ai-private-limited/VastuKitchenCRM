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

/** May this person handle gate passes? Cosmetic: the API checks the same. */
export function useMayUseGatePass(): boolean {
  const { user } = useAuth();
  const perms = useMyPermissions();
  if (!user || user.role === 'CUSTOMER') return false;
  if (user.role === 'ADMIN') return true;
  if (user.role === 'FACTORY' && !user.isLead) return false;
  return !!perms.data && perms.data.gatePass.level === 'EDIT';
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

/** A pass moves quantities, the Dispatch step and stock: refresh all of them. */
function useGateMutation<T>(run: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => {
      for (const key of [['gate-passes'], ['todos'], ['projects'], ['inventory'], ['boq']])
        void qc.invalidateQueries({ queryKey: key });
    },
  });
}

export const useCreateGatePass = (projectId: string) =>
  useGateMutation((body: CreateGatePassBodyDto) =>
    api<GatePassDto>(`/projects/${projectId}/gate-passes`, { method: 'POST', body }),
  );

export const useGoneOut = () =>
  useGateMutation((v: { id: string; everything?: boolean }) =>
    api<GatePassDto>(`/gate-passes/${v.id}/gone-out`, {
      method: 'POST',
      body: v.everything === undefined ? {} : { everything: v.everything },
    }),
  );

export const useCancelGatePass = () =>
  useGateMutation((v: { id: string; reason: string }) =>
    api<GatePassDto>(`/gate-passes/${v.id}/cancel`, { method: 'POST', body: { reason: v.reason } }),
  );

export const useNotSending = (projectId: string) =>
  useGateMutation((v: { variantId: string; notSending: boolean }) =>
    api<ProjectGatePassDto>(`/projects/${projectId}/gate-pass/not-sending`, {
      method: 'PUT',
      body: v,
    }),
  );
