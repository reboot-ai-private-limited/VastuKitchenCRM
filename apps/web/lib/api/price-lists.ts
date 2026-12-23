'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PriceListDto,
  QuoteColourDto,
  QuoteColourInput,
  SavePriceListBodyDto,
  UploadTicketDto,
} from '@vastu/contracts';
import { api } from './client';

const KEY = ['price-lists'];

/** Cubicle price lists and colours. */
export const usePriceLists = (enabled = true) =>
  useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) =>
      api<{ lists: PriceListDto[]; colours: QuoteColourDto[]; terms: string }>('/price-lists', { signal }),
    enabled,
    staleTime: 60_000,
  });

export function useSavePriceList() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string | null; body: SavePriceListBodyDto }) =>
      v.id
        ? api<PriceListDto>(`/price-lists/${v.id}`, { method: 'PUT', body: v.body })
        : api<PriceListDto>('/price-lists', { method: 'POST', body: v.body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useSaveColours() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (colours: QuoteColourInput[]) =>
      api<{ colours: QuoteColourDto[] }>('/price-lists/colours', {
        method: 'PUT',
        body: { colours },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export const signColourUpload = () =>
  api<UploadTicketDto>('/price-lists/colours/upload/sign', { method: 'POST' });
