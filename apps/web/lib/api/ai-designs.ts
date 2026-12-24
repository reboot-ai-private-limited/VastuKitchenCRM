'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AiDesignDto,
  GenerateAiDesignBodyDto,
  GenerateAiDesignResultDto,
  GeneratedAiImageDto,
  SaveAiDesignBodyDto,
  UploadTicketDto,
} from '@vastu/contracts';
import { uploadToTicket } from '@/lib/upload';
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

/** Uploads one generated picture to storage, then records it on the lead. */
export function useSaveAiDesign(leadId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      image,
      ...record
    }: Omit<SaveAiDesignBodyDto, 'publicId'> & { image: GeneratedAiImageDto }) => {
      const blob = await (await fetch(`data:${image.mimeType};base64,${image.data}`)).blob();
      const file = new File([blob], 'design', { type: image.mimeType });
      const ticket = await api<UploadTicketDto>(`/leads/${leadId}/ai-designs/upload/sign`, {
        method: 'POST',
      });
      const uploaded = await uploadToTicket(ticket, file, () => undefined);
      return api<AiDesignDto>(`/leads/${leadId}/ai-designs`, {
        method: 'POST',
        body: { ...record, publicId: uploaded.publicId },
      });
    },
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
