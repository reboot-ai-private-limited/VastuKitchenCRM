'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateDraftBodyDto,
  EmployeeDocumentDto,
  HrDocTypeDto,
  SaveHrDocTypeBodyDto,
  OnboardingDraftDto,
  UploadTicketDto,
  UserDto,
} from '@vastu/contracts';
import { uploadFileToTicket } from '../upload-file';
import { api } from './client';
import { fileFormat } from '../hr-onboarding';

const DRAFTS = ['hr', 'onboarding'] as const;

export const useDrafts = () =>
  useQuery({
    queryKey: [...DRAFTS, 'list'],
    queryFn: ({ signal }) => api<OnboardingDraftDto[]>('/hr/onboarding/drafts', { signal }),
  });

export const useDraft = (userId: string | null) =>
  useQuery({
    queryKey: [...DRAFTS, 'one', userId],
    queryFn: ({ signal }) => api<OnboardingDraftDto>(`/hr/onboarding/${userId}`, { signal }),
    enabled: !!userId,
    retry: false,
  });

export const useDraftUser = (userId: string | null) =>
  useQuery({
    queryKey: [...DRAFTS, 'user', userId],
    queryFn: ({ signal }) => api<UserDto>(`/identity/users/${userId}`, { signal }),
    enabled: !!userId,
    retry: false,
  });

/** Anything saved during onboarding changes what is done and what is missing. */
export function useRefreshOnboarding() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: DRAFTS }),
      qc.invalidateQueries({ queryKey: ['hr', 'profile'] }),
      qc.invalidateQueries({ queryKey: ['hr', 'salary'] }),
      qc.invalidateQueries({ queryKey: ['hr', 'policies'] }),
    ]);
}

export function useCreateDraft() {
  const refresh = useRefreshOnboarding();
  return useMutation({
    mutationFn: (body: CreateDraftBodyDto) =>
      api<UserDto>('/identity/users/draft', { method: 'POST', body }),
    onSuccess: refresh,
  });
}

export function useChangeDraftPhone(userId: string) {
  const refresh = useRefreshOnboarding();
  return useMutation({
    mutationFn: (phone: string) => api<unknown>(`/hr/onboarding/${userId}/phone`, { method: 'POST', body: { phone } }),
    onSuccess: refresh,
  });
}

export function useCompleteOnboarding(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<OnboardingDraftDto>(`/hr/onboarding/${userId}/complete`, { method: 'POST' }),
    // The draft stops existing the moment they go live: do not refetch it (that is the 404 the
    // wizard would show), only everything else.
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({
          queryKey: ['hr'],
          predicate: (q) => !(q.queryKey[1] === 'onboarding' && (q.queryKey[2] === 'one' || q.queryKey[2] === 'user') && q.queryKey[3] === userId),
        }),
        qc.invalidateQueries({ queryKey: ['users'] }),
      ]),
  });
}

export function useDiscardDraft() {
  const refresh = useRefreshOnboarding();
  return useMutation({
    mutationFn: (userId: string) => api(`/hr/onboarding/${userId}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

// ---- documents ----

export const useDocuments = (userId: string | null) =>
  useQuery({
    queryKey: ['hr', 'documents', userId],
    queryFn: ({ signal }) =>
      api<EmployeeDocumentDto[]>(`/hr/employees/${userId}/documents`, { signal }),
    enabled: !!userId,
  });

/** Ticket, upload straight to storage, then register: one call for the screen. */
export function useUploadDocument(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      file: File;
      typeId: string;
      customName?: string;
      number?: string;
      onProgress: (f: number) => void;
    }) => {
      const ticket = await api<UploadTicketDto>(`/hr/employees/${userId}/documents/ticket`, {
        method: 'POST',
        body: {},
      });
      const up = await uploadFileToTicket(ticket, v.file, v.onProgress);
      return api<EmployeeDocumentDto>(`/hr/employees/${userId}/documents`, {
        method: 'POST',
        body: {
          typeId: v.typeId,
          ...(v.customName?.trim() ? { customName: v.customName.trim() } : {}),
          ...(v.number?.trim() ? { number: v.number.trim() } : {}),
          publicId: up.publicId,
          format: fileFormat(v.file.name),
          originalName: v.file.name,
          bytes: up.bytes,
          ...(up.resourceType ? { resourceType: up.resourceType } : {}),
        },
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['hr', 'documents', userId] });
      void qc.invalidateQueries({ queryKey: ['hr', 'onboarding'] });
    },
  });
}

export function useRemoveDocument(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api(`/hr/employees/${userId}/documents/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'documents', userId] }),
  });
}

export function useSetDocumentNumber(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { typeId: string; customName?: string; number: string | null }) =>
      api<EmployeeDocumentDto>(`/hr/employees/${userId}/documents/number`, {
        method: 'PUT',
        body: v,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'documents', userId] }),
  });
}

/* ── document master ───────────────────────────────────────────────────────── */

export const useDocTypes = () =>
  useQuery({
    queryKey: ['hr', 'document-types'],
    queryFn: ({ signal }) => api<HrDocTypeDto[]>('/hr/document-types', { signal }),
  });

export function useSaveDocType(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveHrDocTypeBodyDto) =>
      api<HrDocTypeDto>(id ? `/hr/document-types/${id}` : '/hr/document-types', {
        method: id ? 'PUT' : 'POST',
        body,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'document-types'] }),
  });
}
