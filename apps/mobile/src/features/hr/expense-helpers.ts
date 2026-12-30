import type { ExpenseDto } from '@vastu/contracts';
import type { Tone } from '@/constants/theme';
import { formatDay } from '@/lib/format';
import { monthTitle } from '@/lib/month';

export { EXPENSE_CATEGORY_LABELS as CATEGORY_LABEL } from '@vastu/contracts';

/** Where a claim stands, in words. */
export function expenseState(c: Pick<ExpenseDto, 'status' | 'paid' | 'payMode' | 'payslipMonth' | 'decisionNote'>): { label: string; t: Tone; detail: string } {
  if (c.paid) return { label: 'Paid', t: 'success', detail: `Paid on ${formatDay(c.paid.on)}${c.paid.via === 'PAYSLIP' ? ' with salary' : ''}` };
  if (c.status === 'PENDING') return { label: 'Waiting', t: 'warning', detail: '' };
  if (c.status === 'REJECTED') return { label: 'Rejected', t: 'danger', detail: c.decisionNote ?? '' };
  if (c.status === 'CANCELLED') return { label: 'Cancelled', t: 'neutral', detail: '' };
  return {
    label: 'Approved',
    t: 'info',
    detail: c.payslipMonth ? `On the ${monthTitle(c.payslipMonth)} payslip` : c.payMode === 'SALARY' ? 'Comes with your next salary' : 'HR will pay it separately',
  };
}
