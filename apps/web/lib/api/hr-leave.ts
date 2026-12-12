'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type {
  AdjustLeaveBodyDto,
  DecideLeaveBodyDto,
  GrantLeaveBodyDto,
  LeaveBalancesSheetDto,
  LeaveQuoteDto,
  LeaveRequestBodyDto,
  LeaveRequestDto,
  LeaveTypeBodyDto,
  LeaveTypeDto,
  PersonLeaveDto,
} from '@vastu/contracts';
import { api } from './client';

const TYPES = ['hr', 'leave', 'types'] as const;

export const useLeaveTypes = () =>
  useQuery({
    queryKey: TYPES,
    queryFn: ({ signal }) => api<LeaveTypeDto[]>('/hr/leave/types', { signal }),
  });

export function useSaveLeaveType(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LeaveTypeBodyDto) =>
      api<LeaveTypeDto>(id ? `/hr/leave/types/${id}` : '/hr/leave/types', {
        method: id ? 'PUT' : 'POST',
        body,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'leave'] }),
  });
}

export function useAddLeavePresets() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<LeaveTypeDto[]>('/hr/leave/types/presets', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'leave'] }),
  });
}

export const usePersonLeave = (userId: string | undefined) =>
  useQuery({
    queryKey: ['hr', 'leave', 'person', userId],
    queryFn: ({ signal }) => api<PersonLeaveDto>(`/hr/employees/${userId}/leave`, { signal }),
    enabled: !!userId,
  });

export const useLeaveSheet = (enabled: boolean) =>
  useQuery({
    queryKey: ['hr', 'leave', 'sheet'],
    queryFn: ({ signal }) => api<LeaveBalancesSheetDto>('/hr/leave/balances', { signal }),
    enabled,
  });

export function useAdjustLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AdjustLeaveBodyDto) =>
      api<PersonLeaveDto>('/hr/leave/adjust', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'leave'] }),
  });
}

/** Live cost of a request while the form is filled in. */
export function useLeaveQuote(body: LeaveRequestBodyDto | null) {
  const key = body ? JSON.stringify(body) : null;
  const [settled, setSettled] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setSettled(key), 300);
    return () => clearTimeout(t);
  }, [key]);
  return useQuery({
    queryKey: ['hr', 'leave', 'quote', settled],
    queryFn: ({ signal }) =>
      api<LeaveQuoteDto>('/hr/leave/quote', { method: 'POST', body: JSON.parse(settled!), signal }),
    enabled: settled !== null,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export const useLeaveRequests = (
  view: 'mine' | 'inbox' | 'all',
  status?: LeaveRequestDto['status'],
  enabled = true,
) =>
  useQuery({
    queryKey: ['hr', 'leave', 'requests', view, status ?? 'any'],
    queryFn: ({ signal }) =>
      api<LeaveRequestDto[]>('/hr/leave/requests', { query: { view, status }, signal }),
    enabled,
  });

/** Leave moves balances, requests and the day ledger: refresh everything under ['hr']. */
function useRefreshHr() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['hr'] });
}

export function useAskLeave() {
  const refresh = useRefreshHr();
  return useMutation({
    mutationFn: (body: LeaveRequestBodyDto) =>
      api<LeaveRequestDto>('/hr/leave/requests', { method: 'POST', body }),
    onSuccess: refresh,
  });
}

export function useDecideLeave() {
  const refresh = useRefreshHr();
  return useMutation({
    mutationFn: ({ id, ...body }: DecideLeaveBodyDto & { id: string }) =>
      api<LeaveRequestDto>(`/hr/leave/requests/${id}/decide`, { method: 'POST', body }),
    onSuccess: refresh,
  });
}

export function useCancelLeave() {
  const refresh = useRefreshHr();
  return useMutation({
    mutationFn: (id: string) =>
      api<LeaveRequestDto>(`/hr/leave/requests/${id}/cancel`, { method: 'POST' }),
    onSuccess: refresh,
  });
}

/** Live cost of leave HR is adding for a person. */
export function useGrantLeaveQuote(body: GrantLeaveBodyDto | null) {
  const key = body ? JSON.stringify(body) : null;
  const [settled, setSettled] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setSettled(key), 300);
    return () => clearTimeout(t);
  }, [key]);
  return useQuery({
    queryKey: ['hr', 'leave', 'grant-quote', settled],
    queryFn: ({ signal }) =>
      api<LeaveQuoteDto>('/hr/leave/grant/quote', {
        method: 'POST',
        body: JSON.parse(settled!),
        signal,
      }),
    enabled: settled !== null,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** HR adds leave for a person; approved at once, so attendance and payroll change too. */
export function useGrantLeave() {
  const refresh = useRefreshHr();
  return useMutation({
    mutationFn: (body: GrantLeaveBodyDto) =>
      api<LeaveRequestDto>('/hr/leave/grant', { method: 'POST', body }),
    onSuccess: refresh,
  });
}
