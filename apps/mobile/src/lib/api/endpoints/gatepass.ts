import type {
  CancelGatePassBodyDto,
  CreateGatePassBodyDto,
  GatePassDto,
  GatePassReadyDto,
  GatePassStatus,
  ProjectGatePassDto,
} from '@vastu/contracts';
import { request } from '@/lib/api/client';

export const listGatePasses = (status: GatePassStatus | undefined, signal?: AbortSignal) =>
  request<GatePassDto[]>('GET', `/gate-passes${status ? `?status=${status}` : ''}`, undefined, { signal });

export const listGateReady = (signal?: AbortSignal) =>
  request<GatePassReadyDto[]>('GET', '/gate-passes/ready', undefined, { signal });

export const getProjectGatePass = (projectId: string, signal?: AbortSignal) =>
  request<ProjectGatePassDto>('GET', `/projects/${projectId}/gate-pass`, undefined, { signal });

export const createGatePass = (projectId: string, body: CreateGatePassBodyDto) =>
  request<GatePassDto>('POST', `/projects/${projectId}/gate-passes`, body);

export const markGoneOut = (id: string) => request<GatePassDto>('POST', `/gate-passes/${id}/gone-out`);

export const cancelGatePass = (id: string, body: CancelGatePassBodyDto) =>
  request<GatePassDto>('POST', `/gate-passes/${id}/cancel`, body);
