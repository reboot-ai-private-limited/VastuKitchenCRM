'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddCustomerBodyDto,
  CustomerBillingBodyDto,
  CustomerBillingDto,
  CustomerDto,
  CustomerPhonesDto,
  ImportCustomersBodyDto,
  ImportCustomersResultDto,
  PaginatedDto,
  UpdateCustomerDetailsBodyDto,
} from '@vastu/contracts';
import { api } from './client';

export const CUSTOMER_PAGE_SIZE = 24;
export const CUSTOMER_IMPORT_BATCH = 500;

export const useCustomers = (search: string, page: number, enabled = true, type?: string | null) =>
  useQuery({
    queryKey: ['customers', 'list', search, page, type ?? null],
    queryFn: ({ signal }) =>
      api<PaginatedDto<CustomerDto>>('/customers', {
        query: { search: search || undefined, type, page, pageSize: CUSTOMER_PAGE_SIZE },
        signal,
      }),
    enabled,
    placeholderData: keepPreviousData,
  });

/** Removes an empty customer account (no lead, no project). Admin. */
export function useRemoveCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/customers/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['customers'] }),
  });
}

export const useCustomer = (id: string, enabled = true) =>
  useQuery({
    enabled: enabled && !!id,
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

export function useUpdateCustomerDetails(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: UpdateCustomerDetailsBodyDto) =>
      api<CustomerDto>(`/customers/${id}/details`, { method: 'PATCH', body }),
    onSuccess: refresh,
  });
}

/** Gives a customer with no lead one, so they can be assigned. */
export function useEnsureCustomerRecord(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => api<CustomerDto>(`/customers/${id}/record`, { method: 'POST' }),
    onSuccess: refresh,
  });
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

export const useCustomerBilling = (id: string) =>
  useQuery({
    queryKey: ['customers', 'billing', id],
    queryFn: ({ signal }) => api<CustomerBillingDto>(`/customers/${id}/billing`, { signal }),
  });

export function useSaveCustomerBilling(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CustomerBillingBodyDto) =>
      api<CustomerBillingDto>(`/customers/${id}/billing`, { method: 'PUT', body }),
    onSuccess: (billing) => qc.setQueryData(['customers', 'billing', id], billing),
  });
}
