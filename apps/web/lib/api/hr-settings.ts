'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  EmployeeCodeConfigDto,
  NextEmployeeCodeDto,
  EmployeeProfileDto,
  HrPolicyExplainDto,
  HrPolicyPreviewDto,
  HrPolicyDto,
  HrPolicyType,
  HrScopeDto,
  UpdateEmployeeProfileBodyDto,
} from '@vastu/contracts';
import { api, withQuery } from './client';

const POLICIES = ['hr', 'policies'] as const;

export const useHrPolicies = () =>
  useQuery({
    queryKey: POLICIES,
    queryFn: ({ signal }) => api<HrPolicyDto[]>('/hr/policies', { signal }),
  });

function useInvalidatePolicies() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: POLICIES });
}

export function useSaveHrPolicy(type: HrPolicyType) {
  const invalidate = useInvalidatePolicies();
  return useMutation({
    mutationFn: (body: {
      effectiveFrom: string;
      payload: unknown;
      note?: string | null;
      scope?: HrScopeDto;
    }) => api<HrPolicyDto>(`/hr/policies/${encodeURIComponent(type)}`, { method: 'PUT', body }),
    onSuccess: invalidate,
  });
}

/** Who a rule would change, before saving it (nothing is stored). */
export function usePreviewHrPolicy(type: HrPolicyType) {
  return useMutation({
    mutationFn: (body: { effectiveFrom: string; payload: unknown; scope: HrScopeDto }) =>
      api<HrPolicyPreviewDto>(`/hr/policies/${encodeURIComponent(type)}/preview`, {
        method: 'POST',
        body,
      }),
  });
}

/** Which rule applies to one person, and why. */
export const useExplainPolicy = (type: HrPolicyType, userId: string, enabled = true) =>
  useQuery({
    queryKey: ['hr', 'policies', 'explain', type, userId],
    queryFn: ({ signal }) =>
      api<HrPolicyExplainDto>(`/hr/policies/${encodeURIComponent(type)}/explain`, {
        query: { userId },
        signal,
      }),
    enabled,
  });

export function useResetHrPolicy(type: HrPolicyType) {
  const invalidate = useInvalidatePolicies();
  return useMutation({
    mutationFn: () =>
      api<HrPolicyDto>(`/hr/policies/${encodeURIComponent(type)}/reset`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

export function useDeleteHrPolicyVersion(type: HrPolicyType) {
  const invalidate = useInvalidatePolicies();
  return useMutation({
    mutationFn: (v: { effectiveFrom: string; scope: HrScopeDto }) =>
      api<HrPolicyDto>(
        withQuery(`/hr/policies/${encodeURIComponent(type)}/versions`, {
          effectiveFrom: v.effectiveFrom,
          level: v.scope.level,
          ...(v.scope.ref ? { ref: v.scope.ref } : {}),
        }),
        { method: 'DELETE' },
      ),
    onSuccess: invalidate,
  });
}

const profileKey = (userId: string) => ['hr', 'profile', userId] as const;

export const useEmployeeProfile = (userId: string) =>
  useQuery({
    queryKey: profileKey(userId),
    queryFn: ({ signal }) => api<EmployeeProfileDto>(`/hr/employees/${userId}/profile`, { signal }),
  });

export function useSaveEmployeeProfile(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateEmployeeProfileBodyDto) =>
      api<EmployeeProfileDto>(`/hr/employees/${userId}/profile`, { method: 'PUT', body }),
    onSuccess: (data) => qc.setQueryData(profileKey(userId), data),
  });
}

/* ── employee code ─────────────────────────────────────────────────────────── */

const CODE = ['hr', 'employee-code'] as const;

export const useEmployeeCodeConfig = () =>
  useQuery({
    queryKey: CODE,
    queryFn: ({ signal }) => api<EmployeeCodeConfigDto>('/hr/employee-code', { signal }),
  });

export function useSaveEmployeeCodeConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: EmployeeCodeConfigDto) =>
      api<EmployeeCodeConfigDto>('/hr/employee-code', { method: 'PUT', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: CODE }),
  });
}

/** The next free code, to suggest when adding someone. Fresh each time the form opens. */
export const useNextEmployeeCode = (enabled = true) =>
  useQuery({
    queryKey: [...CODE, 'next'],
    queryFn: ({ signal }) => api<NextEmployeeCodeDto>('/hr/employee-code/next', { signal }),
    enabled,
    staleTime: 0,
    gcTime: 0,
  });
