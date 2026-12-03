import type { LeaveEntryDto, LeaveRequestDto, LeaveTypeDto } from '@vastu/contracts';
import { formatDay } from './format';

/** Pure helpers for the leave screens (tested in hr-leave.test.ts). */

/** 1 → "1 day", 0.5 → "½ day", 2.5 → "2½ days", 1.25 → "1.25 days". */
export function daysLabel(n: number): string {
  const abs = Math.abs(n);
  const whole = Math.floor(abs);
  const frac = abs - whole;
  const text =
    frac === 0.5
      ? `${whole || ''}½`
      : Number.isInteger(abs)
        ? String(abs)
        : String(+abs.toFixed(2));
  return `${n < 0 ? '−' : ''}${text} ${abs === 1 || abs === 0.5 ? 'day' : 'days'}`;
}

export const ENTRY_LABEL: Record<LeaveEntryDto['kind'], string> = {
  ACCRUAL: 'Earned',
  USE: 'Taken',
  CANCEL_USE: 'Given back',
  CARRY_LAPSE: 'Year end',
  ENCASH: 'Paid out',
  ADJUST: 'Changed by HR',
};

export const REQUEST_STATUS_LABEL: Record<LeaveRequestDto['status'], string> = {
  PENDING: 'Waiting for approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

/** "13 Nov 2026", "13 – 16 Nov 2026" or "28 Nov – 2 Dec 2026", plus "(half day)". */
export function rangeLabel(r: Pick<LeaveRequestDto, 'from' | 'to' | 'halfDay'>): string {
  const half = r.halfDay ? ' (half day)' : '';
  if (r.from === r.to) return formatDay(r.from) + half;
  const [a, b] = [formatDay(r.from), formatDay(r.to)];
  const sameMonth = r.from.slice(0, 7) === r.to.slice(0, 7);
  return (
    (sameMonth
      ? `${a.split(' ')[0]} – ${b}`
      : `${a.replace(/ \d{4}$/, r.from.slice(0, 4) === r.to.slice(0, 4) ? '' : ` ${r.from.slice(0, 4)}`)} – ${b}`) +
    half
  );
}

/** "18 days a year · from Senior Designer", "12 days a year", "24 days a year · customised for this person". */
export function describeRule(
  r: { accrualDays: number; carryForwardMax: number | null; from: string; fromName: string | null },
  accrual: 'MONTHLY' | 'YEARLY' | 'NONE' = 'YEARLY',
): string {
  const per = accrual === 'MONTHLY' ? 'a month' : 'a year';
  const source =
    r.from === 'TYPE'
      ? ''
      : r.from === 'EMPLOYEE'
        ? ' · customised for this person'
        : r.from === 'DESIGNATION'
          ? ` · from ${r.fromName ?? 'their designation'}`
          : r.from === 'ROLE'
            ? ` · from the ${r.fromName ?? ''} role`
            : r.from === 'EMPLOYMENT_TYPE'
              ? ' · from their employment type'
              : ' · company rule';
  return `${daysLabel(r.accrualDays)} ${per}${source}`;
}

/** The rules of a type in a line: "12 days a year · pro-rata on joining · nothing carries over · paid". */
export function describeLeaveType(
  t: Pick<
    LeaveTypeDto,
    'paid' | 'accrual' | 'accrualDays' | 'carryForwardMax' | 'encashUnused' | 'proRataOnJoin'
  >,
): string {
  if (t.accrual === 'NONE') return `${t.paid ? 'Paid' : 'Unpaid'}, no balance kept`;
  const earn =
    t.accrual === 'MONTHLY'
      ? `${daysLabel(t.accrualDays)} a month`
      : `${daysLabel(t.accrualDays)} a year`;
  const carry =
    t.carryForwardMax === null
      ? 'all carries over'
      : t.carryForwardMax === 0
        ? `nothing carries over${t.encashUnused ? ' (paid out)' : ''}`
        : `up to ${daysLabel(t.carryForwardMax)} carry over${t.encashUnused ? ', the rest paid out' : ''}`;
  return [earn, t.proRataOnJoin ? 'pro-rata on joining' : null, carry, t.paid ? 'paid' : 'unpaid']
    .filter(Boolean)
    .join(' · ');
}
