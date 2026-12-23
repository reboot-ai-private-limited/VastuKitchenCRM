'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateReturnBodyDto,
  DeliveryDto,
  ListReturnsQueryDto,
  PaginatedDto,
  ReceiptDto,
  ReturnableDto,
  ReturnFiltersDto,
  ReturnKind,
  ReturnOrderDto,
  StockReturnDto,
} from '@vastu/contracts';
import { useCanEdit } from './access';
import { api } from './client';

export type ReturnListFilters = Partial<Omit<ListReturnsQueryDto, 'sortOrder' | 'pageSize'>>;

/** Who may record each kind: taking goods back is receiving work, sending them back is delivery work. */
export function useMayReturn(): Record<ReturnKind, boolean> {
  const stocks = useCanEdit('stocks');
  const receipts = useCanEdit('receipts');
  const deliveries = useCanEdit('deliveries');
  return { CUSTOMER: stocks || receipts, VENDOR: stocks || deliveries };
}

export const useReturns = (f: ReturnListFilters) =>
  useQuery({
    queryKey: ['inventory', 'returns', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<StockReturnDto>>('/inventory/returns', { query: { ...f, pageSize: 20 }, signal }),
    placeholderData: keepPreviousData,
  });

export const useReturnFilters = (kind: ReturnKind, enabled = true) =>
  useQuery({
    enabled,
    queryKey: ['inventory', 'returns', 'filters', kind],
    queryFn: ({ signal }) => api<ReturnFiltersDto>('/inventory/returns/filters', { query: { kind }, signal }),
  });

export const useReturnOrders = (kind: ReturnKind, search: string, enabled: boolean) =>
  useQuery({
    queryKey: ['inventory', 'returns', 'orders', kind, search],
    enabled,
    queryFn: ({ signal }) =>
      api<ReturnOrderDto[]>('/inventory/returns/orders', { query: { kind, search: search || undefined }, signal }),
  });

export const useReturnable = (kind: ReturnKind, orderId: string | null) =>
  useQuery({
    queryKey: ['inventory', 'returns', 'returnable', kind, orderId],
    enabled: !!orderId,
    queryFn: ({ signal }) =>
      api<ReturnableDto>('/inventory/returns/returnable', { query: { kind, orderId: orderId! }, signal }),
  });

/** The dropdown choices for the receipt or delivery list itself. */
export const useMovementFilters = (what: 'receipts' | 'deliveries', enabled: boolean) =>
  useQuery({
    queryKey: ['inventory', what, 'filters'],
    enabled,
    queryFn: ({ signal }) => api<ReturnFiltersDto>(`/inventory/${what}/filters`, { signal }),
  });

/** Receipts or deliveries still waiting, to pick one by its order number. */
export const useWaiting = <K extends 'receipts' | 'deliveries'>(what: K, enabled: boolean) =>
  useQuery({
    queryKey: ['inventory', what, 'waiting'],
    enabled,
    queryFn: ({ signal }) =>
      api<PaginatedDto<K extends 'receipts' ? ReceiptDto : DeliveryDto>>(`/inventory/${what}`, {
        query: { page: 1, pageSize: 100, status: 'READY' },
        signal,
      }),
  });

function useReturnMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory'] }) });
}
export const useCreateReturn = () =>
  useReturnMutation((body: CreateReturnBodyDto) => api<StockReturnDto>('/inventory/returns', { method: 'POST', body }));
export const useCancelReturn = () =>
  useReturnMutation((id: string) => api<StockReturnDto>(`/inventory/returns/${id}/cancel`, { method: 'POST' }));
