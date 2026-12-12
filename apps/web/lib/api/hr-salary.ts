'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  EmployeeSalaryDto,
  ReapplyResultDto,
  SalaryBreakdownDto,
  SalaryPresetDto,
  SalaryPreviewBodyDto,
  SalaryTemplateDto,
  SaveSalaryTemplateBodyDto,
  SetEmployeeSalaryBodyDto,
} from '@vastu/contracts';
import { useEffect, useState } from 'react';
import { api } from './client';

const TEMPLATES = ['hr', 'salary', 'templates'] as const;

/** Monthly gross in force today for everyone who has a salary structure, by user id. */
export const useCurrentSalaries = (enabled = true) =>
  useQuery({
    queryKey: ['hr', 'salary', 'current'],
    enabled,
    queryFn: ({ signal }) => api<Record<string, number>>('/hr/salary/current', { signal }),
  });

/** The company's templates; with `forUser`, also the structure made for that one person. */
export const useSalaryTemplates = (opts?: { forUser?: string }) =>
  useQuery({
    queryKey: TEMPLATES,
    queryFn: ({ signal }) => api<SalaryTemplateDto[]>('/hr/salary/templates', { signal }),
    select: (all) => all.filter((t) => !t.personalFor || t.personalFor === opts?.forUser),
  });

export const useSalaryPresets = () =>
  useQuery({
    queryKey: ['hr', 'salary', 'presets'],
    queryFn: ({ signal }) => api<SalaryPresetDto[]>('/hr/salary/presets', { signal }),
    staleTime: Infinity,
  });

export function useSaveSalaryTemplate(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveSalaryTemplateBodyDto) =>
      api<SalaryTemplateDto>(id ? `/hr/salary/templates/${id}` : '/hr/salary/templates', {
        method: id ? 'PUT' : 'POST',
        body,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES }),
  });
}

/** A value that settles `ms` after it stops changing (live previews while typing). */
function useSettled<T>(value: T, ms = 350): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

/** Live breakdown for a CTC. `body` null = nothing to work out yet. */
export function useSalaryPreview(body: SalaryPreviewBodyDto | null) {
  const settled = useSettled(body ? JSON.stringify(body) : null);
  return useQuery({
    queryKey: ['hr', 'salary', 'preview', settled],
    queryFn: ({ signal }) =>
      api<SalaryBreakdownDto>('/hr/salary/preview', {
        method: 'POST',
        body: JSON.parse(settled!),
        signal,
      }),
    enabled: settled !== null,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** Who a re-apply from `effectiveFrom` would change (nothing is saved). */
export const useReapplyPreview = (templateId: string, effectiveFrom: string) =>
  useQuery({
    queryKey: ['hr', 'salary', 'reapply', templateId, effectiveFrom],
    queryFn: ({ signal }) =>
      api<ReapplyResultDto>(`/hr/salary/templates/${templateId}/reapply/preview`, {
        method: 'POST',
        body: { effectiveFrom },
        signal,
      }),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom),
    retry: false,
  });

export function useReapply(templateId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (effectiveFrom: string) =>
      api<ReapplyResultDto>(`/hr/salary/templates/${templateId}/reapply`, {
        method: 'POST',
        body: { effectiveFrom },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr'] }),
  });
}

const salaryKey = (userId: string) => ['hr', 'employee-salary', userId] as const;

export const useEmployeeSalary = (userId: string) =>
  useQuery({
    queryKey: salaryKey(userId),
    queryFn: ({ signal }) => api<EmployeeSalaryDto>(`/hr/employees/${userId}/salary`, { signal }),
  });

export function useSetEmployeeSalary(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SetEmployeeSalaryBodyDto) =>
      api<EmployeeSalaryDto>(`/hr/employees/${userId}/salary`, { method: 'PUT', body }),
    onSuccess: (data) => {
      qc.setQueryData(salaryKey(userId), data);
      void qc.invalidateQueries({ queryKey: TEMPLATES });
    },
  });
}

export function useRemoveSalaryRevision(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (revisionId: string) =>
      api<EmployeeSalaryDto>(`/hr/employees/${userId}/salary/${revisionId}`, { method: 'DELETE' }),
    onSuccess: (data) => qc.setQueryData(salaryKey(userId), data),
  });
}
