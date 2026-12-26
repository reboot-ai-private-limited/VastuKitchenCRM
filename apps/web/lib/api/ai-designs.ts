'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AiDesignDto,
  GenerateAiDesignBodyDto,
  GenerateAiDesignResultDto,
  SaveAiDesignBodyDto,
  SendAiDesignBodyDto,
} from '@vastu/contracts';
import { api } from './client';

const key = (leadId: string) => ['leads', 'ai-designs', leadId];

export const useAiDesigns = (leadId: string) =>
  useQuery({
    queryKey: key(leadId),
    queryFn: ({ signal }) => api<AiDesignDto[]>(`/leads/${leadId}/ai-designs`, { signal }),
  });

export const useGenerateAiDesign = (leadId: string) =>
  useMutation({
    mutationFn: (body: GenerateAiDesignBodyDto) =>
      api<GenerateAiDesignResultDto>(`/leads/${leadId}/ai-designs/generate`, {
        method: 'POST',
        body,
      }),
  });

/** Records one generated picture on the lead; the API puts the file into storage. */
export function useSaveAiDesign(leadId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveAiDesignBodyDto) =>
      api<AiDesignDto>(`/leads/${leadId}/ai-designs`, { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(leadId) }),
  });
}

export function useDeleteAiDesign(leadId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/leads/${leadId}/ai-designs/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(leadId) }),
  });
}

export function useSendAiDesign(leadId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: SendAiDesignBodyDto & { id: string }) =>
      api<AiDesignDto>(`/leads/${leadId}/ai-designs/${id}/send`, { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(leadId) }),
  });
}
