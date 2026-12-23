import type {
  AttendanceDayDto,
  LedgerDayDto,
  PermissionRow,
  RoleName,
} from '@vastu/contracts';
import type { Tone } from '@/constants/theme';
import { formatINR } from '@/lib/format';

/** What the HR parts of the app may show this person. Mirrors the web's HR menu rules (hr-nav.ts). */
export interface HrAccess {
  /** Own leave: balances, asking, cancelling (the API needs the Leave section). */
  leave: boolean;
  /** Own payslips (open to every staff member). */
  payslips: boolean;
  /** Leave and correction requests to approve or reject. */
  approvals: boolean;
}

const sees = (p: PermissionRow[keyof PermissionRow] | undefined) => !!p && p.level !== 'NONE';
const editsAll = (p: PermissionRow[keyof PermissionRow] | undefined) =>
  !!p && p.level === 'EDIT' && p.scope === 'ALL';

/**
 * `perms` is the person's row from `/access/me`; while it loads (or if it fails) the role decides,
 * so the menu never flickers empty. Team leads approve their own role's requests.
 */
export function hrAccess(
  user: { role: RoleName; isLead: boolean } | null,
  perms: PermissionRow | undefined,
): HrAccess {
  if (!user || user.role === 'CUSTOMER') return { leave: false, payslips: false, approvals: false };
  if (user.role === 'ADMIN') return { leave: true, payslips: true, approvals: true };
  if (!perms) {
    return { leave: true, payslips: true, approvals: user.role === 'HR' || user.isLead };
  }
  return {
    leave: sees(perms.leave),
    payslips: true,
    approvals: user.isLead || editsAll(perms.leave) || editsAll(perms.attendance) || editsAll(perms.salary),
  };
}

// ---- the day ledger ----

export type DayStatus = LedgerDayDto['status'];

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  PRESENT: 'Present',
  HALF_DAY: 'Half day',
  ABSENT: 'Absent',
  WEEKLY_OFF: 'Weekly off',
  HOLIDAY: 'Holiday',
  LEAVE: 'Leave',
  FUTURE: 'Upcoming',
};

export const DAY_STATUS_TONE: Record<DayStatus, Tone> = {
  PRESENT: 'success',
  HALF_DAY: 'warning',
  ABSENT: 'danger',
  WEEKLY_OFF: 'neutral',
  HOLIDAY: 'info',
  LEAVE: 'accent',
  FUTURE: 'neutral',
};

/** The old attendance status, for when the ledger cannot be loaded. */
const FROM_PUNCHES: Record<AttendanceDayDto['status'], DayStatus> = {
  PRESENT: 'PRESENT',
  ABSENT: 'ABSENT',
  OFF: 'WEEKLY_OFF',
  FUTURE: 'FUTURE',
};

/** One calendar day: the punches (times, method, place) with the ledger's verdict on it. */
export type MergedDay = AttendanceDayDto & { ledger: LedgerDayDto | null; dayStatus: DayStatus };

/**
 * Joins the punches month (`/attendance/...`) with the day ledger (`/hr/.../day-ledger`) by date.
 * The ledger decides the status (half day, holiday, leave…); without it the punches do.
 */
export function mergeLedger(
  punches: AttendanceDayDto[],
  ledger: LedgerDayDto[] | undefined,
): MergedDay[] {
  const byDate = new Map((ledger ?? []).map((d) => [d.date, d]));
  return punches.map((d) => {
    const l = byDate.get(d.date) ?? null;
    let dayStatus: DayStatus = l ? l.status : FROM_PUNCHES[d.status];
    if (!l && d.holiday) dayStatus = 'HOLIDAY';
    return { ...d, ledger: l, dayStatus };
  });
}

/** A short line under the date: holiday or leave name, late, early exit, hours worked. */
export function ledgerNotes(l: LedgerDayDto | null): string[] {
  if (!l) return [];
  const out: string[] = [];
  if (l.holiday) out.push(l.holiday);
  if (l.leaveType) out.push(`${l.leaveType} leave`);
  if (l.late) out.push('Late');
  if (l.leftEarly) out.push('Left early');
  if (l.workedMinutes !== null && l.workedMinutes > 0) out.push(`Worked ${formatMinutes(l.workedMinutes)}`);
  if (l.lop > 0) out.push(`Unpaid ${formatDays(l.lop)}`);
  return out;
}

// ---- numbers ----

/** `1 day`, `½ day`, `2½ days`, `0.25 day`. Leave and pay are counted in halves (sometimes quarters). */
export function formatDays(n: number): string {
  const whole = Math.trunc(n);
  const frac = Math.abs(n - whole);
  let text: string;
  if (frac === 0) text = String(whole);
  else if (frac === 0.5) text = whole === 0 ? (n < 0 ? '-½' : '½') : `${whole}½`;
  else text = String(Math.round(n * 100) / 100);
  return `${text} ${n !== 0 && Math.abs(n) <= 1 ? 'day' : 'days'}`;
}

/** `7h 30m` from minutes. */
export function formatMinutes(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Payroll money is integer paise: 1234567 → ₹12,346 (whole rupees, as on the printed payslip). */
export function formatPaise(paise: number): string {
  return formatINR(Math.round(paise / 100));
}

// ---- time entry ----

const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** `HH:mm` in IST from an ISO instant ('' if none). */
export function instantToClock(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const ist = new Date(ms + 330 * 60_000);
  return `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`;
}

/** The ISO instant for a date and an IST clock time. */
export const clockToInstant = (date: string, hhmm: string) => `${date}T${hhmm}:00+05:30`;

/** Why a correction request cannot be sent, or null. Same rules as the web form. */
export function correctionProblem(input: {
  date: string;
  today: string;
  inAt: string;
  outAt: string;
  reason: string;
}): string | null {
  if (input.date > input.today) return 'You can only correct a day that has passed or today.';
  if (!CLOCK_RE.test(input.inAt.trim())) return 'Enter the in-time as HH:mm (24 hours), e.g. 09:30.';
  const out = input.outAt.trim();
  if (out && !CLOCK_RE.test(out)) return 'Enter the out-time as HH:mm (24 hours), or leave it empty.';
  if (out && out < input.inAt.trim()) return 'The out-time must be after the in-time.';
  if (input.reason.trim().length < 3) return 'Write a short reason (at least 3 letters).';
  return null;
}
