'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateLoanBodyDto, LoanDto, UpdateLoanBodyDto } from '@vastu/contracts';
import { api } from './client';

export const useLoans = (filter: { userId?: string; status?: LoanDto['status'] } = {}) =>
  useQuery({
    queryKey: ['hr', 'loans', filter.userId ?? 'all', filter.status ?? 'any'],
    queryFn: ({ signal }) => api<LoanDto[]>('/hr/loans', { query: filter, signal }),
  });

export function useCreateLoan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateLoanBodyDto) => api<LoanDto>('/hr/loans', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'loans'] }),
  });
}

export function useUpdateLoan(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateLoanBodyDto) =>
      api<LoanDto>(`/hr/loans/${id}`, { method: 'PATCH', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'loans'] }),
  });
}
