import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CancelGatePassBodyDto, CreateGatePassBodyDto, GatePassStatus } from '@vastu/contracts';
import {
  cancelGatePass,
  createGatePass,
  getProjectGatePass,
  listGatePasses,
  listGateReady,
  markGoneOut,
} from '@/lib/api/endpoints/gatepass';
import { useMyPermissions } from '@/features/hr/use-hr';
import { useSession } from '@/lib/auth/session';
import { gateAccess } from './gatepass-helpers';

const KEY = ['gate-passes'] as const;

export function useGateAccess() {
  const { user } = useSession();
  const perms = useMyPermissions();
  return { ...gateAccess(user, perms.data), loading: perms.isPending && !!user };
}

export const useGatePasses = (status: GatePassStatus | undefined, enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'list', status ?? 'ALL'],
    queryFn: ({ signal }) => listGatePasses(status, signal),
    enabled,
  });

export const useGateReady = (enabled: boolean) =>
  useQuery({ queryKey: [...KEY, 'ready'], queryFn: ({ signal }) => listGateReady(signal), enabled });

export const useProjectGatePass = (projectId: string, enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'project', projectId],
    queryFn: ({ signal }) => getProjectGatePass(projectId, signal),
    enabled,
    retry: false,
  });

/** A pass changes the passes and adds a line to the project chat: refresh both. */
function useRefreshed() {
  const qc = useQueryClient();
  return () => {
    for (const key of [KEY, ['todos'], ['projects']] as const)
      void qc.invalidateQueries({ queryKey: key });
  };
}

export function useCreateGatePass(projectId: string) {
  const refresh = useRefreshed();
  return useMutation({
    mutationFn: (body: CreateGatePassBodyDto) => createGatePass(projectId, body),
    onSuccess: refresh,
  });
}

export function useGoneOut() {
  const refresh = useRefreshed();
  return useMutation({ mutationFn: (id: string) => markGoneOut(id), onSuccess: refresh });
}

export function useCancelGatePass() {
  const refresh = useRefreshed();
  return useMutation({
    mutationFn: (v: { id: string; body: CancelGatePassBodyDto }) => cancelGatePass(v.id, v.body),
    onSuccess: refresh,
  });
}
