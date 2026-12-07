import type {
  AddValueEntryBodyDto,
  ProjectValueDto,
  ListOpsQueryDto,
  OpsCardDto,
  OpsProjectDto,
  RecordPaymentBodyDto,
} from '@vastu/contracts';
import { request } from '@/lib/api/client';

const base = (projectId: string) => `/operations/${encodeURIComponent(projectId)}`;

export const listOps = (q: Partial<ListOpsQueryDto> = {}, signal?: AbortSignal) => {
  const params = new URLSearchParams();
  params.set('view', q.view ?? 'mine');
  if (q.stage) params.set('stage', q.stage);
  if (q.lateOnly) params.set('lateOnly', 'true');
  return request<OpsCardDto[]>('GET', `/operations?${params.toString()}`, undefined, { signal });
};

export const getOpsJob = (projectId: string, signal?: AbortSignal) =>
  request<OpsProjectDto>('GET', base(projectId), undefined, { signal });

export const resolveOpsRequirement = (projectId: string, id: string, resolution?: string) =>
  request<OpsProjectDto>(
    'POST',
    `${base(projectId)}/requirements/${encodeURIComponent(id)}/resolve`,
    resolution ? { resolution } : {},
  );

export const recordOpsPayment = (projectId: string, body: RecordPaymentBodyDto) =>
  request<OpsProjectDto>('POST', `${base(projectId)}/payments`, body);

export const removeOpsPayment = (projectId: string, paymentId: string) =>
  request<OpsProjectDto>(
    'DELETE',
    `${base(projectId)}/payments/${encodeURIComponent(paymentId)}`,
  );

export const setOpsOrderValue = (projectId: string, orderValue: number) =>
  request<OpsProjectDto>('PATCH', `${base(projectId)}/order-value`, { orderValue });

export const getProjectValue = (projectId: string, signal?: AbortSignal) =>
  request<ProjectValueDto>('GET', `${base(projectId)}/value`, undefined, { signal });

export const addProjectValue = (projectId: string, body: AddValueEntryBodyDto) =>
  request<ProjectValueDto>('POST', `${base(projectId)}/value`, body);
