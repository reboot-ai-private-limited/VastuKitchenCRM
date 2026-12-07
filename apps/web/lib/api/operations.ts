'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CompleteStageBodyDto,
  ListOpsQueryDto,
  OpsCardDto,
  OpsItemKey,
  OpsProjectDto,
  OpsStageKey,
  RaiseRequirementBodyDto,
  RecordPaymentBodyDto,
  SetForecastBodyDto,
  SetItemBodyDto,
  UploadTicketDto,
} from '@vastu/contracts';
import type { AddValueEntryBodyDto, ProjectValueDto } from '@vastu/contracts';
import { api } from './client';

const base = (projectId: string) => `/operations/${projectId}`;

export const useOpsList = (q: Partial<ListOpsQueryDto>) =>
  useQuery({
    queryKey: ['operations', 'list', q],
    queryFn: ({ signal }) =>
      api<OpsCardDto[]>('/operations', {
        query: {
          view: q.view ?? 'mine',
          stage: q.stage,
          lateOnly: q.lateOnly ? 'true' : undefined,
        },
        signal,
      }),
  });

export const useOpsJob = (projectId: string, enabled = true) =>
  useQuery({
    queryKey: ['operations', 'job', projectId],
    queryFn: ({ signal }) => api<OpsProjectDto>(base(projectId), { signal }),
    enabled,
    retry: false,
  });

/** Every mutation answers with the whole job: put it straight in the cache, refresh the lists. */
function useJobMutation<V>(projectId: string, call: (v: V) => Promise<OpsProjectDto>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: (job) => {
      qc.setQueryData(['operations', 'job', projectId], job);
      void qc.invalidateQueries({ queryKey: ['operations', 'list'] });
      // Payment to-dos finish (or reopen) when money moves.
      void qc.invalidateQueries({ queryKey: ['todos'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });
}

export const useSetForecast = (projectId: string) =>
  useJobMutation(projectId, (v: { stage: OpsStageKey; body: SetForecastBodyDto }) =>
    api<OpsProjectDto>(`${base(projectId)}/stages/${v.stage}/forecast`, {
      method: 'PUT',
      body: v.body,
    }),
  );

export const useSetItem = (projectId: string) =>
  useJobMutation(projectId, (v: { stage: OpsStageKey; item: OpsItemKey; body: SetItemBodyDto }) =>
    api<OpsProjectDto>(`${base(projectId)}/stages/${v.stage}/items/${v.item}`, {
      method: 'PUT',
      body: v.body,
    }),
  );

export const useCompleteStage = (projectId: string) =>
  useJobMutation(projectId, (v: { stage: OpsStageKey; body: CompleteStageBodyDto }) =>
    api<OpsProjectDto>(`${base(projectId)}/stages/${v.stage}/complete`, {
      method: 'POST',
      body: v.body,
    }),
  );

export const useRaiseRequirement = (projectId: string) =>
  useJobMutation(projectId, (body: RaiseRequirementBodyDto) =>
    api<OpsProjectDto>(`${base(projectId)}/requirements`, { method: 'POST', body }),
  );

export const useResolveRequirement = (projectId: string) =>
  useJobMutation(projectId, (v: { id: string; resolution?: string }) =>
    api<OpsProjectDto>(`${base(projectId)}/requirements/${v.id}/resolve`, {
      method: 'POST',
      body: v.resolution ? { resolution: v.resolution } : {},
    }),
  );

export const signOpsUpload = (projectId: string) =>
  api<UploadTicketDto>(`${base(projectId)}/uploads/sign`, { method: 'POST' });

export const useRecordPayment = (projectId: string) =>
  useJobMutation(projectId, (body: RecordPaymentBodyDto) =>
    api<OpsProjectDto>(`${base(projectId)}/payments`, { method: 'POST', body }),
  );

export const useRemovePayment = (projectId: string) =>
  useJobMutation(projectId, (paymentId: string) =>
    api<OpsProjectDto>(`${base(projectId)}/payments/${paymentId}`, { method: 'DELETE' }),
  );

export const useSetOrderValue = (projectId: string) =>
  useJobMutation(projectId, (orderValue: number) =>
    api<OpsProjectDto>(`${base(projectId)}/order-value`, { method: 'PATCH', body: { orderValue } }),
  );

export const useRemoveItemFile = (projectId: string) =>
  useJobMutation(projectId, (v: { stage: OpsStageKey; item: OpsItemKey; publicId: string }) =>
    api<OpsProjectDto>(`${base(projectId)}/stages/${v.stage}/items/${v.item}/files`, {
      method: 'DELETE',
      query: { publicId: v.publicId },
    }),
  );

export const useRemoveRequirementMedia = (projectId: string) =>
  useJobMutation(projectId, (v: { requirementId: string; publicId: string }) =>
    api<OpsProjectDto>(`${base(projectId)}/requirements/${v.requirementId}/media`, {
      method: 'DELETE',
      query: { publicId: v.publicId },
    }),
  );

export const useProjectValue = (projectId: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: ['operations', 'value', projectId],
    queryFn: () => api<ProjectValueDto>(`${base(projectId)}/value`),
    // People who may not see money get "not found": show nothing, ask once.
    retry: false,
  });

export function useAddValue(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AddValueEntryBodyDto) =>
      api<ProjectValueDto>(`${base(projectId)}/value`, { method: 'POST', body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['operations'] });
      void client.invalidateQueries({ queryKey: ['projects'] });
      void client.invalidateQueries({ queryKey: ['todos'] });
    },
  });
}
