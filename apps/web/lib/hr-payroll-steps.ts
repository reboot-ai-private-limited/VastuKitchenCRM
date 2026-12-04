import type { PayrollRunDetailDto } from '@vastu/contracts';

/** A payroll run is worked through in four steps. */
export const PAYROLL_STEPS = [
  { id: 'prepare', label: 'Prepare' },
  { id: 'adjust', label: 'Adjustments' },
  { id: 'review', label: 'Review' },
  { id: 'pay', label: 'Approve & pay' },
] as const;
export type PayrollStepId = (typeof PAYROLL_STEPS)[number]['id'];

export const isPayrollStep = (v: string | null | undefined): v is PayrollStepId =>
  PAYROLL_STEPS.some((s) => s.id === v);

/** A draft starts at Prepare; a run that is already finalized or paid opens on its last step. */
export const defaultStep = (status: PayrollRunDetailDto['status']): PayrollStepId =>
  status === 'DRAFT' ? 'prepare' : 'pay';

/** Steps before the current one read as done; all of them once the run is finalized or paid. */
export function stepStates(
  current: PayrollStepId,
  status: PayrollRunDetailDto['status'],
): Record<PayrollStepId, 'done' | 'current' | 'todo'> {
  const at = PAYROLL_STEPS.findIndex((s) => s.id === current);
  return Object.fromEntries(
    PAYROLL_STEPS.map((s, i) => [
      s.id,
      s.id === current ? 'current' : i < at || (status !== 'DRAFT' && s.id !== 'pay') ? 'done' : 'todo',
    ]),
  ) as Record<PayrollStepId, 'done' | 'current' | 'todo'>;
}

/** What still needs a look before finalizing, from the figures themselves. */
export function payrollChecks(r: Pick<PayrollRunDetailDto, 'payslips' | 'skipped' | 'notes'>) {
  const warnings = r.payslips.reduce((n, p) => n + p.warnings.length, 0);
  return { warnings, skipped: r.skipped.length, notes: r.notes.length };
}
