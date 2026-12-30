import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DecideLeaveBodyDto,
  DecideRegularizationBodyDto,
  LeaveRequestBodyDto,
  LeaveRequestDto,
  RegularizationDto,
  RequestRegularizationBodyDto,
} from '@vastu/contracts';
import {
  cancelLeave,
  cancelRegularization,
  decideLeave,
  decideRegularization,
  getDayLedger,
  getLedgerMonth,
  getMyPermissions,
  getOvertime,
  getPayslip,
  getPersonLeave,
  listHolidays,
  listLeaveRequests,
  listMyPayslips,
  listRegularizations,
  quoteLeave,
  requestLeave,
  requestRegularization,
  type RequestView,
} from '@/lib/api/endpoints/hr';
import { useSession } from '@/lib/auth/session';
import { hrAccess } from './hr-helpers';
import { useExpenses } from './use-expenses';

/** The person's row of the roles & permissions matrix (drives the HR menu, like the web). */
export function useMyPermissions() {
  const { user } = useSession();
  return useQuery({
    queryKey: ['access', 'me', user?.id, user?.role],
    queryFn: ({ signal }) => getMyPermissions(signal),
    enabled: !!user && user.role !== 'CUSTOMER',
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: false,
  });
}

export function useHrAccess() {
  const { user } = useSession();
  const perms = useMyPermissions();
  return hrAccess(user ? { role: user.role, isLead: user.isLead } : null, perms.data);
}

// ---- ledger, overtime, holidays ----

export const useDayLedger = (userId: string | undefined, month: string) =>
  useQuery({
    queryKey: ['hr', 'ledger', userId, month],
    queryFn: ({ signal }) => getDayLedger(userId!, month, signal),
    enabled: !!userId,
    // An older API, or no access to this person: the screen falls back to the punches.
    retry: false,
  });

export const useLedgerMonth = (month: string, enabled = true) =>
  useQuery({
    queryKey: ['hr', 'ledger-month', month],
    queryFn: ({ signal }) => getLedgerMonth(month, signal),
    enabled,
    retry: false,
  });

export const useOvertime = (userId: string | undefined, month: string) =>
  useQuery({
    queryKey: ['hr', 'overtime', userId, month],
    queryFn: ({ signal }) => getOvertime(userId!, month, signal),
    enabled: !!userId,
    retry: false,
  });

export const useHolidays = (year: number) =>
  useQuery({
    queryKey: ['hr', 'holidays', year],
    queryFn: ({ signal }) => listHolidays(year, signal),
    staleTime: 60 * 60_000,
  });

// ---- corrections ----

const REGS = ['hr', 'regularizations'] as const;

export const useRegularizations = (view: RequestView, status?: RegularizationDto['status']) =>
  useQuery({
    queryKey: [...REGS, view, status ?? 'any'],
    queryFn: ({ signal }) => listRegularizations(view, status, signal),
  });

function useRegsChanged() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: REGS });
    void qc.invalidateQueries({ queryKey: ['hr', 'ledger'] });
    void qc.invalidateQueries({ queryKey: ['attendance'] });
  };
}

export function useRequestRegularization() {
  const changed = useRegsChanged();
  return useMutation({
    mutationFn: (body: RequestRegularizationBodyDto) => requestRegularization(body),
    onSuccess: changed,
  });
}

export function useDecideRegularization() {
  const changed = useRegsChanged();
  return useMutation({
    mutationFn: (v: { id: string } & DecideRegularizationBodyDto) =>
      decideRegularization(v.id, { decision: v.decision, note: v.note ?? null }),
    onSuccess: changed,
  });
}

export function useCancelRegularization() {
  const changed = useRegsChanged();
  return useMutation({ mutationFn: (id: string) => cancelRegularization(id), onSuccess: changed });
}

// ---- leave ----

const LEAVE = ['hr', 'leave'] as const;

export const usePersonLeave = (userId: string | undefined) =>
  useQuery({
    queryKey: [...LEAVE, 'person', userId],
    queryFn: ({ signal }) => getPersonLeave(userId!, signal),
    enabled: !!userId,
  });

/** What a request would use, re-asked as the form changes; `null` while the form is incomplete. */
export const useLeaveQuote = (body: LeaveRequestBodyDto | null) =>
  useQuery({
    queryKey: [...LEAVE, 'quote', body],
    queryFn: ({ signal }) => quoteLeave(body!, signal),
    enabled: !!body,
    retry: false,
  });

export const useLeaveRequests = (view: RequestView | 'all', status?: LeaveRequestDto['status']) =>
  useQuery({
    queryKey: [...LEAVE, 'requests', view, status ?? 'any'],
    queryFn: ({ signal }) => listLeaveRequests(view, status, signal),
  });

/** How many leave requests, corrections and expense claims wait on me. Only asked when I can approve. */
export function usePendingApprovals(enabled: boolean): number {
  const leave = useQuery({
    queryKey: [...LEAVE, 'requests', 'inbox', 'PENDING'],
    queryFn: ({ signal }) => listLeaveRequests('inbox', 'PENDING', signal),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
  const regs = useQuery({
    queryKey: [...REGS, 'inbox', 'PENDING'],
    queryFn: ({ signal }) => listRegularizations('inbox', 'PENDING', signal),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
  const claims = useExpenses('inbox', enabled);
  const mine = (r: { canDecide: boolean }) => r.canDecide;
  return (leave.data ?? []).filter(mine).length + (regs.data ?? []).filter(mine).length + (claims.data ?? []).filter(mine).length;
}

function useLeaveChanged() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: LEAVE });
    void qc.invalidateQueries({ queryKey: ['hr', 'ledger'] });
  };
}

export function useRequestLeave() {
  const changed = useLeaveChanged();
  return useMutation({ mutationFn: (body: LeaveRequestBodyDto) => requestLeave(body), onSuccess: changed });
}

export function useDecideLeave() {
  const changed = useLeaveChanged();
  return useMutation({
    mutationFn: (v: { id: string } & DecideLeaveBodyDto) =>
      decideLeave(v.id, { decision: v.decision, note: v.note ?? null }),
    onSuccess: changed,
  });
}

export function useCancelLeave() {
  const changed = useLeaveChanged();
  return useMutation({ mutationFn: (id: string) => cancelLeave(id), onSuccess: changed });
}

// ---- payslips ----

export const useMyPayslips = () =>
  useQuery({ queryKey: ['hr', 'payslips', 'me'], queryFn: ({ signal }) => listMyPayslips(signal) });

export const usePayslip = (id: string) =>
  useQuery({
    queryKey: ['hr', 'payslips', id],
    queryFn: ({ signal }) => getPayslip(id, signal),
    enabled: !!id,
  });
