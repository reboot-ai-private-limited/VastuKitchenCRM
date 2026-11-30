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

export const startOps = (projectId: string) =>
  request<OpsProjectDto>('POST', `${base(projectId)}/start`, {});

export const setOpsForecast = (
  projectId: string,
  stage: OpsStageKey,
  body: SetForecastBodyDto,
) => request<OpsProjectDto>('PUT', `${base(projectId)}/stages/${stage}/forecast`, body);

export const setOpsItem = (
  projectId: string,
  stage: OpsStageKey,
  item: OpsItemKey,
  body: SetItemBodyDto,
) => request<OpsProjectDto>('PUT', `${base(projectId)}/stages/${stage}/items/${item}`, body);

export const completeOpsStage = (
  projectId: string,
  stage: OpsStageKey,
  body: CompleteStageBodyDto = {},
) => request<OpsProjectDto>('POST', `${base(projectId)}/stages/${stage}/complete`, body);

export const raiseOpsRequirement = (projectId: string, body: RaiseRequirementBodyDto) =>
  request<OpsProjectDto>('POST', `${base(projectId)}/requirements`, body);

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
