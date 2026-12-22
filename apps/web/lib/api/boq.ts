'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BoqDto, CatalogVariantDto, SaveBoqBodyDto } from '@vastu/contracts';
import { api, apiBlob } from './client';

/** A project's BOQ with live stock. Lives inside the project's BOQ to-do. */
export const useBoq = (projectId: string, enabled = true) =>
  useQuery({
    queryKey: ['boq', projectId],
    queryFn: ({ signal }) => api<BoqDto>(`/projects/${projectId}/boq`, { signal }),
    enabled,
  });

/** The BOQ as a PDF for Back office: opens it in a new tab so it can be printed or shared. */
export async function openBoqPdf(projectId: string): Promise<void> {
  const blob = await apiBlob(`/projects/${projectId}/boq/pdf`);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const useBoqProducts = (projectId: string, search: string, enabled: boolean) =>
  useQuery({
    queryKey: ['boq', projectId, 'products', search],
    queryFn: ({ signal }) =>
      api<CatalogVariantDto[]>(`/projects/${projectId}/boq/products`, {
        query: { search: search || undefined, limit: 15 },
        signal,
      }),
    enabled,
  });

export function useSaveBoq(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveBoqBodyDto) => api<BoqDto>(`/projects/${projectId}/boq`, { method: 'PUT', body }),
    onSuccess: (d) => qc.setQueryData(['boq', projectId], d),
  });
}

export function useCreateBoqOrders(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<BoqDto>(`/projects/${projectId}/boq/orders`, { method: 'POST' }),
    onSuccess: (d) => {
      qc.setQueryData(['boq', projectId], d);
      void qc.invalidateQueries({ queryKey: ['inventory'] });
    },
  });
}
