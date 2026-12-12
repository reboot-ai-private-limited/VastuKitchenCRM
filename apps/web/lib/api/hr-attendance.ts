'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DayAdjustBodyDto,
  DayAdjustmentDto,
  DayLedgerDto,
  DecideRegularizationBodyDto,
  HolidayDto,
  LedgerMonthDto,
  OvertimeMonthDto,
  OvertimeSheetDto,
  RegularizationDto,
  RequestRegularizationBodyDto,
  HolidaysBulkResultDto,
  SaveHolidayBodyDto,
  SaveHolidaysBulkBodyDto,
} from '@vastu/contracts';
import { api } from './client';

const HOLIDAYS = ['hr', 'holidays'] as const;

export const useHolidays = (year: number) =>
  useQuery({
    queryKey: [...HOLIDAYS, year],
    queryFn: ({ signal }) => api<HolidayDto[]>('/hr/holidays', { query: { year }, signal }),
  });

/** Holidays change working days everywhere: refresh attendance and salary views too. */
function useInvalidateCalendars() {
  const qc = useQueryClient();
  // Every attendance view (board, months, ledger) lives under ['hr'].
  return () => qc.invalidateQueries({ queryKey: ['hr'] });
}

export function useSaveHoliday(id: string | null) {
  const invalidate = useInvalidateCalendars();
  return useMutation({
    mutationFn: (body: SaveHolidayBodyDto) =>
      api<HolidayDto>(id ? `/hr/holidays/${id}` : '/hr/holidays', {
        method: id ? 'PUT' : 'POST',
        body,
      }),
    onSuccess: invalidate,
  });
}

export function useSaveHolidaysBulk() {
  const invalidate = useInvalidateCalendars();
  return useMutation({
    mutationFn: (body: SaveHolidaysBulkBodyDto) =>
      api<HolidaysBulkResultDto>('/hr/holidays/bulk', { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export function useRemoveHoliday() {
  const invalidate = useInvalidateCalendars();
  return useMutation({
    mutationFn: (id: string) => api(`/hr/holidays/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

export const useLedgerMonth = (month: string) =>
  useQuery({
    queryKey: ['hr', 'ledger', 'month', month],
    queryFn: ({ signal }) => api<LedgerMonthDto>('/hr/day-ledger', { query: { month }, signal }),
  });

export const useMyOvertime = (userId: string, month: string, enabled = true) =>
  useQuery({
    queryKey: ['hr', 'overtime', userId, month],
    queryFn: ({ signal }) =>
      api<OvertimeMonthDto>(`/hr/employees/${userId}/overtime`, { query: { month }, signal }),
    enabled: enabled && !!userId,
  });

export const usePersonLedger = (userId: string, month: string, enabled = true) =>
  useQuery({
    queryKey: ['hr', 'ledger', userId, month],
    queryFn: ({ signal }) =>
      api<DayLedgerDto>(`/hr/employees/${userId}/day-ledger`, { query: { month }, signal }),
    enabled: enabled && !!userId,
  });

const REGS = ['hr', 'regularizations'] as const;

export const useRegularizations = (view: 'mine' | 'inbox', status?: RegularizationDto['status']) =>
  useQuery({
    queryKey: [...REGS, view, status ?? 'all'],
    queryFn: ({ signal }) =>
      api<RegularizationDto[]>('/hr/regularizations', { query: { view, status }, signal }),
  });

export function useRequestRegularization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RequestRegularizationBodyDto) =>
      api<RegularizationDto>('/hr/regularizations', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: REGS }),
  });
}

export function useDecideRegularization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: DecideRegularizationBodyDto & { id: string }) =>
      api<RegularizationDto>(`/hr/regularizations/${id}/decide`, { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr'] }),
  });
}

export function useCancelRegularization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<RegularizationDto>(`/hr/regularizations/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: REGS }),
  });
}

/** Admin/HR: everyone's overtime for a month. */
export const useOvertimeSheet = (month: string) =>
  useQuery({
    queryKey: ['hr', 'overtime', 'sheet', month],
    queryFn: ({ signal }) => api<OvertimeSheetDto>('/hr/overtime', { query: { month }, signal }),
    // Keep the rows on screen while another month loads.
    placeholderData: keepPreviousData,
  });

/** HR changes one person's day (status, times, overtime, paid or unpaid leave). */
export function useAdjustDay(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ date, ...body }: DayAdjustBodyDto & { date: string }) =>
      api<DayAdjustmentDto>(`/hr/employees/${userId}/days/${date}/adjust`, { method: 'PUT', body }),
    // Boards, months, overtime and payroll all read the edited day.
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr'] }),
  });
}

/** Back to what the records say. */
export function useClearDayAdjust(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (date: string) => api(`/hr/employees/${userId}/days/${date}/adjust`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr'] }),
  });
}
