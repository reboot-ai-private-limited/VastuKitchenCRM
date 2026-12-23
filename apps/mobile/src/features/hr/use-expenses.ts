import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateExpenseBodyDto, ExpenseConfigDto, ExpenseDto, UploadTicketDto } from '@vastu/contracts';
import { request } from '@/lib/api/client';
import { postToTicket, type PickedImage } from '@/lib/api/upload';

const KEY = ['hr', 'expenses'] as const;

export const useExpenseConfig = (enabled = true) =>
  useQuery({
    queryKey: [...KEY, 'config'],
    queryFn: ({ signal }) => request<ExpenseConfigDto>('GET', '/hr/expenses/config', undefined, { signal }),
    enabled,
    // An older API has no claims: the menu item just stays away.
    retry: false,
    staleTime: 60_000,
  });

export const useExpenses = (view: 'mine' | 'inbox', enabled = true) =>
  useQuery({
    queryKey: [...KEY, view],
    queryFn: ({ signal }) => request<ExpenseDto[]>('GET', `/hr/expenses?view=${view}`, undefined, { signal }),
    enabled,
  });

function useExpenseAction<V>(fn: (v: V) => Promise<ExpenseDto>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }) });
}

/** Uploads the proofs straight to storage, then adds the claim. */
export const useAddExpense = () =>
  useExpenseAction(async ({ files, ...body }: Omit<CreateExpenseBodyDto, 'proofs' | 'userId'> & { files: PickedImage[] }) => {
    const proofs = [];
    for (const file of files) {
      const ticket = await request<UploadTicketDto>('POST', '/hr/expenses/ticket', {});
      const up = await postToTicket(ticket, file, () => {});
      proofs.push({ publicId: up.public_id, name: file.name, format: file.name.split('.').pop()!.toLowerCase(), bytes: up.bytes || 1 });
    }
    return request<ExpenseDto>('POST', '/hr/expenses', { ...body, proofs });
  });

/** Is "Expenses" worth a place in the menu: claims are on, or I already have some. */
export function useExpensesInMenu(staff: boolean): boolean {
  const config = useExpenseConfig(staff);
  const mine = useExpenses('mine', staff && config.data?.enabled === false);
  return config.data?.enabled === true || (mine.data?.length ?? 0) > 0;
}

export const useDecideExpense = () =>
  useExpenseAction((v: { id: string; decision: 'APPROVED' | 'REJECTED'; note?: string | null }) =>
    request<ExpenseDto>('POST', `/hr/expenses/${encodeURIComponent(v.id)}/decide`, { decision: v.decision, note: v.note ?? null }),
  );

export const useCancelExpense = () => useExpenseAction((id: string) => request<ExpenseDto>('POST', `/hr/expenses/${encodeURIComponent(id)}/cancel`, {}));
