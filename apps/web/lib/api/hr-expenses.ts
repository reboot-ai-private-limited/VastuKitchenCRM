'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateExpenseBodyDto, ExpenseConfigDto, ExpenseDto, ExpensePayMode, UploadTicketDto } from '@vastu/contracts';
import { uploadFileToTicket } from '../upload-file';
import { api } from './client';

const KEY = ['hr', 'expenses'] as const;
export type ExpenseView = 'mine' | 'inbox' | 'all';

export const useExpenseConfig = () =>
  useQuery({ queryKey: [...KEY, 'config'], queryFn: ({ signal }) => api<ExpenseConfigDto>('/hr/expenses/config', { signal }) });

export const useExpenses = (view: ExpenseView, enabled = true) =>
  useQuery({
    queryKey: [...KEY, view],
    queryFn: ({ signal }) => api<ExpenseDto[]>('/hr/expenses', { query: { view }, signal }),
    enabled,
  });

/** A change to a claim also changes draft payslips. */
function useExpenseAction<V>(fn: (v: V) => Promise<ExpenseDto>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: ['hr', 'payroll'] });
    },
  });
}

/** Uploads the proof files straight to storage, then adds the claim. */
export const useAddExpense = () =>
  useExpenseAction(async ({ files, ...body }: Omit<CreateExpenseBodyDto, 'proofs'> & { files: File[] }) => {
    const proofs = [];
    for (const file of files) {
      const ticket = await api<UploadTicketDto>('/hr/expenses/ticket', { method: 'POST', body: body.userId ? { userId: body.userId } : {} });
      const up = await uploadFileToTicket(ticket, file, () => {});
      proofs.push({ publicId: up.publicId, name: file.name, format: file.name.split('.').pop()!.toLowerCase(), bytes: up.bytes });
    }
    return api<ExpenseDto>('/hr/expenses', { method: 'POST', body: { ...body, proofs } });
  });

export const useDecideExpense = () =>
  useExpenseAction((v: { id: string; decision: 'APPROVED' | 'REJECTED'; note: string | null }) =>
    api<ExpenseDto>(`/hr/expenses/${v.id}/decide`, { method: 'POST', body: { decision: v.decision, note: v.note } }),
  );
export const useCancelExpense = () => useExpenseAction((id: string) => api<ExpenseDto>(`/hr/expenses/${id}/cancel`, { method: 'POST' }));
export const useExpensePayMode = () =>
  useExpenseAction((v: { id: string; payMode: ExpensePayMode }) =>
    api<ExpenseDto>(`/hr/expenses/${v.id}/pay-mode`, { method: 'POST', body: { payMode: v.payMode } }),
  );
export const usePayExpense = () =>
  useExpenseAction((v: { id: string; paidOn: string; reference: string | null }) =>
    api<ExpenseDto>(`/hr/expenses/${v.id}/pay`, { method: 'POST', body: { paidOn: v.paidOn, reference: v.reference } }),
  );
