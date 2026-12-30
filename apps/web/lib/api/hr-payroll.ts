'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddAdjustmentBodyDto,
  FinalizePayrollBodyDto,
  SetLoanRecoveryBodyDto,
  MarkPaidBodyDto,
  MyPayslipsDto,
  OvertimeDecisionBodyDto,
  OvertimeDecisionBulkBodyDto,
  OvertimeDecisionResultDto,
  OvertimeHistoryDto,
  OvertimeSheetDto,
  PayrollRunDetailDto,
  PayrollRunDto,
  PayslipDto,
  PayslipEmailsDto,
  SetOvertimePlanBodyDto,
  SetPayslipDaysBodyDto,
} from '@vastu/contracts';
import { api, apiBlob } from './client';

const RUNS = ['hr', 'payroll'] as const;

export const usePayrollRuns = () =>
  useQuery({
    queryKey: [...RUNS, 'runs'],
    queryFn: ({ signal }) => api<PayrollRunDto[]>('/hr/payroll/runs', { signal }),
  });

export const usePayrollRun = (id: string | null) =>
  useQuery({
    queryKey: [...RUNS, 'run', id],
    queryFn: ({ signal }) => api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}`, { signal }),
    enabled: !!id,
  });

/** Every run action returns the run; keep the cache in step. */
function useRunAction<V>(fn: (v: V) => Promise<PayrollRunDetailDto>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (run) => {
      qc.setQueryData([...RUNS, 'run', run.id], run);
      void qc.invalidateQueries({ queryKey: [...RUNS, 'runs'] });
      void qc.invalidateQueries({ queryKey: [...RUNS, 'emails', run.id] });
      void qc.invalidateQueries({ queryKey: ['hr', 'payslips'] });
      if (run.kind === 'SETTLEMENT') {
        void qc.invalidateQueries({ queryKey: ['hr', 'lifecycle'] });
        void qc.invalidateQueries({ queryKey: ['hr', 'leave'] });
        void qc.invalidateQueries({ queryKey: ['hr', 'expenses'] });
      }
    },
  });
}

/** Asks again every few seconds while any mail is still on its way. */
export const usePayslipEmails = (id: string) =>
  useQuery({
    queryKey: [...RUNS, 'emails', id],
    queryFn: ({ signal }) => api<PayslipEmailsDto>(`/hr/payroll/runs/${id}/emails`, { signal }),
    refetchInterval: (q) => (q.state.data?.rows.some((r) => r.status === 'QUEUED' || r.status === 'SENDING') ? 3000 : false),
  });
export function useSendPayslipEmails(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userIds?: string[]) =>
      api<PayslipEmailsDto>(`/hr/payroll/runs/${id}/emails`, { method: 'POST', body: userIds ? { userIds } : {} }),
    onSuccess: (data) => qc.setQueryData([...RUNS, 'emails', id], data),
  });
}

export const useCreatePayrollRun = () =>
  useRunAction((month: string) =>
    api<PayrollRunDetailDto>('/hr/payroll/runs', { method: 'POST', body: { month } }),
  );
export const useRecalculateRun = (id: string) =>
  useRunAction(() =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/recalculate`, { method: 'POST' }),
  );
/** Finalize the people given, or everyone who is ready when none are. */
export const useFinalizeRun = (id: string) =>
  useRunAction((body: FinalizePayrollBodyDto) =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/finalize`, { method: 'POST', body }),
  );
/** Work one person's draft out again from attendance (fills their days table). */
export const useRefreshPerson = (id: string) =>
  useRunAction((userId: string) =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/payslips/${userId}/refresh`, { method: 'POST' }),
  );
export const useReopenPerson = (id: string) =>
  useRunAction((v: { userId: string; reason: string }) =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/payslips/${v.userId}/reopen`, { method: 'POST', body: { reason: v.reason } }),
  );
export const useReopenRun = (id: string) =>
  useRunAction((reason: string) =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/reopen`, { method: 'POST', body: { reason } }),
  );
export const useMarkPaid = (id: string) =>
  useRunAction((body: MarkPaidBodyDto) =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/paid`, { method: 'POST', body }),
  );
export const useSetPayslipDays = (id: string, userId: string) =>
  useRunAction((body: SetPayslipDaysBodyDto) =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/payslips/${userId}/days`, {
      method: 'PUT',
      body,
    }),
  );
export const useSetOvertimePlan = (id: string, userId: string) =>
  useRunAction((body: SetOvertimePlanBodyDto) =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/payslips/${userId}/overtime`, {
      method: 'PUT',
      body,
    }),
  );
export const useAddAdjustment = (id: string, userId: string) =>
  useRunAction((body: AddAdjustmentBodyDto) =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/payslips/${userId}/adjustments`, {
      method: 'POST',
      body,
    }),
  );
export const useSetLoanRecovery = (id: string, userId: string) =>
  useRunAction((v: { adjustmentId: string; body: SetLoanRecoveryBodyDto }) =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/payslips/${userId}/loans/${v.adjustmentId}`, {
      method: 'PUT',
      body: v.body,
    }),
  );
export const useRemoveAdjustment = (id: string, userId: string) =>
  useRunAction((adjustmentId: string) =>
    api<PayrollRunDetailDto>(
      `/hr/payroll/runs/${id}/payslips/${userId}/adjustments/${adjustmentId}`,
      { method: 'DELETE' },
    ),
  );

/** One person's finalized payslips, for the HR view of an employee. */
export const usePersonPayslips = (userId: string, enabled = true) =>
  useQuery({
    queryKey: ['hr', 'payslips', 'person', userId],
    enabled,
    queryFn: ({ signal }) => api<MyPayslipsDto>(`/hr/payroll/people/${userId}/payslips`, { signal }),
  });

export const useMyPayslips = () =>
  useQuery({
    queryKey: ['hr', 'payslips', 'me'],
    queryFn: ({ signal }) => api<MyPayslipsDto>('/hr/payslips/me', { signal }),
  });
export const usePayslip = (id: string) =>
  useQuery({
    queryKey: ['hr', 'payslips', id],
    queryFn: ({ signal }) => api<PayslipDto>(`/hr/payslips/${id}`, { signal }),
  });

export const EXPORTS = [
  { kind: 'register', label: 'Salary register (CSV)', file: 'register.csv' },
  { kind: 'bank', label: 'Bank transfer (CSV)', file: 'bank.csv' },
  { kind: 'ecr', label: 'EPF ECR (text)', file: 'ecr.txt' },
  { kind: 'esi', label: 'ESI contributions (CSV)', file: 'esi.csv' },
  { kind: 'pt', label: 'Professional tax (CSV)', file: 'professional-tax.csv' },
  { kind: 'tds', label: 'Income tax deducted (CSV)', file: 'tds.csv' },
] as const;

/** Files need the bearer header, so they are fetched as a blob and saved from memory. */
export async function downloadPayrollExport(
  runId: string,
  month: string,
  e: (typeof EXPORTS)[number],
): Promise<void> {
  const blob = await apiBlob(`/hr/payroll/runs/${runId}/export/${e.kind}`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `payroll-${month}-${e.file}`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Only the overtime and payroll screens depend on an overtime choice; nothing else is refetched. */
const refreshOvertime = (qc: ReturnType<typeof useQueryClient>) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: ['hr', 'overtime'] }),
    qc.invalidateQueries({ queryKey: ['hr', 'payroll'] }),
  ]);

/**
 * HR's overtime choice for one person and month (from the Overtime page). The row follows the
 * choice at once; if the server says no, it goes back and the reason is shown.
 */
export function useDecideOvertime(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OvertimeDecisionBodyDto) =>
      api<{ saved: boolean; reason: string | null }>(`/hr/payroll/overtime/${userId}/decision`, { method: 'PUT', body }),
    onMutate: async (body) => {
      const key = ['hr', 'overtime', 'sheet', body.month];
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<OvertimeSheetDto>(key);
      if (before)
        qc.setQueryData<OvertimeSheetDto>(key, {
          ...before,
          rows: before.rows.map((r) =>
            r.userId === userId && r.payout
              ? { ...r, payout: { ...r.payout, decision: { carryMinutes: body.carryMinutes, payDueMinutes: body.payDueMinutes } } }
              : r,
          ),
        });
      return { key, before };
    },
    onError: (_e, _b, ctx) => ctx?.before && qc.setQueryData(ctx.key, ctx.before),
    onSuccess: (r, _b, ctx) => r.saved || (ctx?.before && qc.setQueryData(ctx.key, ctx.before)),
    onSettled: () => refreshOvertime(qc),
  });
}

/** The same choice for several people. */
export function useDecideOvertimeMany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OvertimeDecisionBulkBodyDto) =>
      api<OvertimeDecisionResultDto>('/hr/payroll/overtime/decisions', { method: 'POST', body }),
    onSettled: () => refreshOvertime(qc),
  });
}

/** One person's overtime history (day edits, choices, what payroll paid or held back). */
export const useOvertimeHistory = (userId: string, enabled = true) =>
  useQuery({
    queryKey: ['hr', 'overtime', 'history', userId],
    queryFn: ({ signal }) => api<OvertimeHistoryDto>(`/hr/payroll/overtime/${userId}/history`, { signal }),
    enabled: enabled && !!userId,
  });
