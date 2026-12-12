import type { OvertimeSheetDto } from '@vastu/contracts';

type Row = OvertimeSheetDto['rows'][number];

/**
 * What the row shows: from the month's payslip when there is one, otherwise what HR's saved choice
 * (or "pay everything allowed") will give once payroll is worked out.
 */
export function viewOf(r: Row) {
  const p = r.payout;
  const rate = r.ratePerHour ?? 0;
  const carryChoice = p?.decision?.carryMinutes ?? 0;
  const heldNow = r.allowed ? Math.min(r.totalMinutes, carryChoice) : 0;
  // Before payroll, and while it is a draft with a saved choice, the row follows the choice (so a change shows at once).
  const expected = !p || p.status === 'NOT_RUN' || (p.status === 'DRAFT' && !!p.decision);
  const paidMin = expected ? (r.allowed ? r.totalMinutes - heldNow : 0) : p.paidMinutes;
  const paidAmt = expected ? Math.round((paidMin / 60) * rate * 100) : p.paidAmount;
  const dueMin = expected ? heldNow : p.dueMinutes;
  const dueAmt = expected ? Math.round((heldNow / 60) * rate * 100) : p.dueAmount;
  const before = Math.max(0, (p?.previousDueMinutes ?? 0) - (p?.duePaidMinutes ?? 0));
  const beforeAmt = Math.max(0, (p?.previousDueAmount ?? 0) - (p?.duePaidAmount ?? 0));
  const state = !r.allowed ? 'NOT_ALLOWED' : r.totalMinutes === 0 ? 'NONE' : dueMin >= r.totalMinutes ? 'HELD' : dueMin > 0 ? 'PART' : 'PAID';
  return { expected, paidMin, paidAmt, dueMin, dueAmt, before, beforeAmt, state, locked: p?.status === 'FINALIZED', draft: p?.status === 'DRAFT' } as const;
}

