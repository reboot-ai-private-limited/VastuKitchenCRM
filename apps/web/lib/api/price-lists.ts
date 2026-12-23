'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PriceListDto,
  QuoteChoiceDto,
  QuoteChoiceInput,
  SavePriceListBodyDto,
  UploadTicketDto,
} from '@vastu/contracts';
import { api } from './client';

const KEY = ['price-lists'];

/** Cubicle price lists and line choices. */
export const usePriceLists = (enabled = true) =>
  useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) =>
      api<{ lists: PriceListDto[]; choices: QuoteChoiceDto[] }>('/price-lists', { signal }),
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

export function useSaveChoices() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (choices: QuoteChoiceInput[]) =>
      api<{ choices: QuoteChoiceDto[] }>('/price-lists/choices', {
        method: 'PUT',
        body: { choices },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export const signPictureUpload = () =>
  api<UploadTicketDto>('/price-lists/choices/upload/sign', { method: 'POST' });
