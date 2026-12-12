'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddAdjustmentBodyDto,
  MarkPaidBodyDto,
  MyPayslipsDto,
  OvertimeDecisionBodyDto,
  OvertimeDecisionBulkBodyDto,
  OvertimeDecisionResultDto,
  OvertimeHistoryDto,
  PayrollRunDetailDto,
  PayrollRunDto,
  PayslipDto,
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
      void qc.invalidateQueries({ queryKey: ['hr', 'payslips'] });
    },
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
export const useFinalizeRun = (id: string) =>
  useRunAction(() =>
    api<PayrollRunDetailDto>(`/hr/payroll/runs/${id}/finalize`, { method: 'POST' }),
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
export const useRemoveAdjustment = (id: string, userId: string) =>
  useRunAction((adjustmentId: string) =>
    api<PayrollRunDetailDto>(
      `/hr/payroll/runs/${id}/payslips/${userId}/adjustments/${adjustmentId}`,
      { method: 'DELETE' },
    ),
  );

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

/** HR's overtime choice for one person and month (from the Overtime page). */
export function useDecideOvertime(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OvertimeDecisionBodyDto) =>
      api<{ saved: boolean; reason: string | null }>(`/hr/payroll/overtime/${userId}/decision`, { method: 'PUT', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr'] }),
  });
}

/** The same choice for several people. */
export function useDecideOvertimeMany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OvertimeDecisionBulkBodyDto) =>
      api<OvertimeDecisionResultDto>('/hr/payroll/overtime/decisions', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr'] }),
  });
}

/** One person's overtime history (day edits, choices, what payroll paid or held back). */
export const useOvertimeHistory = (userId: string, enabled = true) =>
  useQuery({
    queryKey: ['hr', 'overtime', 'history', userId],
    queryFn: ({ signal }) => api<OvertimeHistoryDto>(`/hr/payroll/overtime/${userId}/history`, { signal }),
    enabled: enabled && !!userId,
  });
