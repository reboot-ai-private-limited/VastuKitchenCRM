'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddCustomerBodyDto,
  CustomerDto,
  CustomerPhonesDto,
  ImportCustomersBodyDto,
  ImportCustomersResultDto,
  OrphanCustomerDto,
  PaginatedDto,
} from '@vastu/contracts';
import { api } from './client';

export const CUSTOMER_PAGE_SIZE = 24;
export const CUSTOMER_IMPORT_BATCH = 500;

export const useCustomers = (search: string, page: number, enabled = true) =>
  useQuery({
    queryKey: ['customers', 'list', search, page],
    queryFn: ({ signal }) =>
      api<PaginatedDto<CustomerDto>>('/customers', {
        query: { search: search || undefined, page, pageSize: CUSTOMER_PAGE_SIZE },
        signal,
      }),
    enabled,
    placeholderData: keepPreviousData,
  });

/** Customer accounts no lead points at (Admin): they never show in the list, yet hold their phone. */
export const useOrphanCustomers = (enabled = true) =>
  useQuery({
    queryKey: ['customers', 'orphans'],
    queryFn: ({ signal }) => api<OrphanCustomerDto[]>('/customers/orphans', { signal }),
    enabled,
  });

export function useRemoveOrphanCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/customers/orphans/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['customers'] }),
  });
}

export const useCustomer = (id: string) =>
  useQuery({
    queryKey: ['customers', 'detail', id],
    queryFn: ({ signal }) => api<CustomerDto>(`/customers/${id}`, { signal }),
  });

/** A customer is a lead too (their record), so lists of leads and the dashboard change with them. */
function useRefresh() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['customers'] }),
      qc.invalidateQueries({ queryKey: ['leads'] }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
}

export function useAddCustomer() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: AddCustomerBodyDto) =>
      api<CustomerDto>('/customers', { method: 'POST', body }),
    onSuccess: refresh,
  });
}

/** One batch of at most 500 rows; the dialog sends bigger files as several, in order. */
export function useImportCustomersBatch() {
  return useMutation({
    mutationFn: (body: ImportCustomersBodyDto) =>
      api<ImportCustomersResultDto>('/customers/import', { method: 'POST', body }),
  });
}

export const useRefreshCustomers = useRefresh;

export function useStartNewProject(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => api<CustomerDto>(`/customers/${id}/new-project`, { method: 'POST' }),
    onSuccess: refresh,
  });
}

export const useCustomerPhones = (id: string) =>
  useQuery({
    queryKey: ['customers', 'phones', id],
    queryFn: ({ signal }) => api<CustomerPhonesDto>(`/identity/customers/${id}/phones`, { signal }),
  });

export function useAddCustomerPhone(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (phone: string) =>
      api<CustomerPhonesDto>(`/identity/customers/${id}/phones`, {
        method: 'POST',
        body: { phone },
      }),
    onSuccess: (data) => qc.setQueryData(['customers', 'phones', id], data),
  });
}

export function useRemoveCustomerPhone(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (phone: string) =>
      api<CustomerPhonesDto>(`/identity/customers/${id}/phones/${encodeURIComponent(phone)}`, {
        method: 'DELETE',
      }),
    onSuccess: (data) => qc.setQueryData(['customers', 'phones', id], data),
  });
}
