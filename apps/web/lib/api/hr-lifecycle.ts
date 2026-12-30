'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  LifecycleAlertDto,
  PayrollRunDetailDto,
  PersonLifecycleDto,
  StartExitBodyDto,
  TransferDepartmentBodyDto,
} from '@vastu/contracts';
import { api } from './client';

const key = (userId: string) => ['hr', 'lifecycle', userId] as const;

export const useLifecycleAlerts = (enabled = true) =>
  useQuery({
    queryKey: ['hr', 'lifecycle', 'alerts'],
    queryFn: ({ signal }) => api<LifecycleAlertDto[]>('/hr/lifecycle/alerts', { signal }),
    enabled,
  });

export const usePersonLifecycle = (userId: string) =>
  useQuery({
    queryKey: key(userId),
    queryFn: ({ signal }) =>
      api<PersonLifecycleDto>(`/hr/employees/${userId}/lifecycle`, { signal }),
  });

function useAction<V>(userId: string, path: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: V) =>
      api<PersonLifecycleDto>(`/hr/employees/${userId}/lifecycle/${path}`, {
        method: 'POST',
        body,
      }),
    onSuccess: (d) => {
      qc.setQueryData(key(userId), d);
      void qc.invalidateQueries({ queryKey: ['hr'] });
    },
  });
}

export const useTransferDepartment = (userId: string) =>
  useAction<TransferDepartmentBodyDto>(userId, 'transfer');
export const useConfirmProbation = (userId: string) =>
  useAction<{ date: string; note: string | null }>(userId, 'confirm');
export const useExtendProbation = (userId: string) =>
  useAction<{ probationEndsOn: string; reason: string }>(userId, 'extend-probation');
export const useStartExit = (userId: string) => useAction<StartExitBodyDto>(userId, 'exit');
export const useCancelExit = (userId: string) =>
  useAction<{ reason: string }>(userId, 'cancel-exit');

export function useStartSettlement(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<PayrollRunDetailDto>(`/hr/employees/${userId}/lifecycle/settlement`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr'] }),
  });
}
