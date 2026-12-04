'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateLetterBodyDto, GeneratedLetterDto, LetterTemplateDto, SaveLetterTemplateBodyDto } from '@vastu/contracts';
import { api } from './client';

const LETTERS = ['hr', 'letters'] as const;
const TEMPLATES = ['hr', 'letter-templates'] as const;

export const useLetterTemplates = (enabled = true) =>
  useQuery({ queryKey: TEMPLATES, queryFn: ({ signal }) => api<LetterTemplateDto[]>('/hr/letter-templates', { signal }), enabled });

export function useSaveLetterTemplate(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveLetterTemplateBodyDto) =>
      api<LetterTemplateDto>(id ? `/hr/letter-templates/${id}` : '/hr/letter-templates', { method: id ? 'PUT' : 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES }),
  });
}

export const useLetters = (userId?: string, enabled = true) =>
  useQuery({
    queryKey: [...LETTERS, userId ?? 'all'],
    queryFn: ({ signal }) => api<GeneratedLetterDto[]>('/hr/letters', { ...(userId ? { query: { userId } } : {}), signal }),
    enabled,
  });

export function useCreateLetter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateLetterBodyDto) => api<GeneratedLetterDto>('/hr/letters', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: LETTERS }),
  });
}

export function useIssueLetter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<GeneratedLetterDto>(`/hr/letters/${id}/issue`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: LETTERS }),
  });
}

export function useDeleteLetter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<unknown>(`/hr/letters/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: LETTERS }),
  });
}
