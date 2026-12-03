'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateDraftBodyDto,
  EmployeeDocumentDto,
  HrDocumentType,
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

export function useCompleteOnboarding(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<OnboardingDraftDto>(`/hr/onboarding/${userId}/complete`, { method: 'POST' }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['hr'] }),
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
      type: HrDocumentType;
      label: string;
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
          type: v.type,
          ...(v.label.trim() ? { label: v.label.trim() } : {}),
          publicId: up.publicId,
          format: fileFormat(v.file.name),
          originalName: v.file.name,
          bytes: up.bytes,
          ...(up.resourceType ? { resourceType: up.resourceType } : {}),
        },
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'documents', userId] }),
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
