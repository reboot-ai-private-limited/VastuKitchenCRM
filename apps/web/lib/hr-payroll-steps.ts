import type { PayrollRunDetailDto, PayslipDto } from '@vastu/contracts';

/** A payroll run is worked through in two steps: one table to run it, one list to finalize and pay. */
export const PAYROLL_STEPS = [
  { id: 'run', label: 'Run payroll' },
  { id: 'finalize', label: 'Finalize & pay' },
] as const;
export type PayrollStepId = (typeof PAYROLL_STEPS)[number]['id'];

export const isPayrollStep = (v: string | null | undefined): v is PayrollStepId =>
  PAYROLL_STEPS.some((s) => s.id === v);

/** A draft opens on the table; a run with everyone finalized opens on the finalize list. */
export const defaultStep = (status: PayrollRunDetailDto['status']): PayrollStepId =>
  status === 'DRAFT' ? 'run' : 'finalize';

export function stepStates(
  current: PayrollStepId,
  status: PayrollRunDetailDto['status'],
): Record<PayrollStepId, 'done' | 'current' | 'todo'> {
  return {
    run: current === 'run' ? 'current' : 'done',
    finalize: current === 'finalize' ? 'current' : status === 'DRAFT' ? 'todo' : 'done',
  };
}

/** What still needs a look before finalizing, from the figures themselves. */
export function payrollChecks(r: Pick<PayrollRunDetailDto, 'payslips' | 'skipped' | 'notes'>) {
  const warnings = r.payslips.reduce((n, p) => n + p.warnings.length, 0);
  return { warnings, skipped: r.skipped.length, notes: r.notes.length };
}

const isBasic = (l: { code: string; name: string }) => /^basic/i.test(l.code) || /^basic/i.test(l.name);
/** A plain fixed salary or daily wage is one line, "Salary" or "Wages": that is the basic. */
const isPlainPay = (l: { code: string; name: string }) => /^(salary|wages?|daily wage|pay)\b/i.test(l.name) || /^(salary|wages?)$/i.test(l.code);
const isLoan = (a: { label: string }) => /^(advance|loan) recovery/i.test(a.label);
const isOvertime = (a: { label: string }) => /^overtime/i.test(a.label);

/** One person's row in the payroll table. Money is in paise. */
export interface PayrollRow {
  workingDays: number;
  worked: number;
  leave: number;
  lopDays: number;
  basic: number;
  allowances: number;
  overtimePaid: number;
  overtimePaidMinutes: number;
  overtimeDue: number;
  overtimeDueMinutes: number;
  overtimeMinutes: number;
  loan: number;
  /** Owed on loans and advances before this month's recovery (paise). */
  loanBalance: number;
  /** Everything taken off, the loan included. */
  deductions: number;
  net: number;
  /** HR changed days or typed overtime by hand. */
  changed: boolean;
  /** Overtime is not paid for this person (their rule or the company's). */
  overtimeOff: boolean;
  /** Working days paid (working days less loss of pay), as the payslip words it: 9 of 25. */
  paidWorking: number;
  /** Net pay is below zero: cannot be finalized until fixed. */
  blocked: boolean;
}

export function rowOf(p: PayslipDto): PayrollRow {
  const earn = p.lines.filter((l) => l.kind === 'EARNING');
  const named = earn.some(isBasic);
  const basicOf = named ? isBasic : isPlainPay;
  const basic = earn.filter(basicOf).reduce((s, l) => s + l.amount, 0);
  const extraEarn = p.adjustments.filter((a) => a.kind === 'EARNING' && !isOvertime(a)).reduce((s, a) => s + a.amount, 0);
  const allowances = earn.filter((l) => !basicOf(l)).reduce((s, l) => s + l.amount, 0) + extraEarn;
  const ot = p.overtime;
  const overtimePaid = p.adjustments.filter((a) => a.kind === 'EARNING' && isOvertime(a)).reduce((s, a) => s + a.amount, 0);
  const sumMin = (m: { WORKING_DAY: number; WEEKLY_OFF: number; HOLIDAY: number }) => m.WORKING_DAY + m.WEEKLY_OFF + m.HOLIDAY;
  const paidMinutes = (ot ? sumMin(ot.effective) : 0) + (ot?.duePaid?.minutes ?? 0);
  return {
    workingDays: p.days.workingDays,
    worked: p.days.present + p.days.halfDays / 2,
    leave: p.days.leave,
    lopDays: p.days.lopDays,
    basic,
    allowances,
    overtimePaid,
    overtimePaidMinutes: paidMinutes,
    overtimeDue: ot?.dueAfter?.amount ?? 0,
    overtimeDueMinutes: ot?.dueAfter?.minutes ?? 0,
    overtimeMinutes: ot ? sumMin(ot.system) : 0,
    loan: p.adjustments.filter((a) => a.kind === 'DEDUCTION' && isLoan(a)).reduce((s, a) => s + a.amount, 0),
    loanBalance: p.adjustments.filter((a) => a.kind === 'DEDUCTION' && isLoan(a)).reduce((s, a) => s + (a.loan?.balance ?? 0), 0),
    deductions: p.totals.deductions,
    net: p.totals.net,
    changed: p.dayRows.some((d) => d.edited) || p.adjustments.some((a) => !a.auto),
    overtimeOff: ot ? !ot.allowed : false,
    paidWorking: Math.max(0, p.days.workingDays - p.days.lopDays),
    blocked: p.totals.net < 0,
  };
}

/** Where a person stands in the run. */
export const isFinal = (p: Pick<PayslipDto, 'status'>) => p.status !== 'DRAFT';
