import type { LifecycleAlertDto, LifecycleEventDto } from '@vastu/contracts';
import { addDays } from './format';

/** Pure helpers for the lifecycle screens (tested in hr-lifecycle.test.ts). */

export const EVENT_LABEL: Record<LifecycleEventDto['type'], string> = {
  PROBATION_CONFIRMED: 'Confirmed',
  DEPARTMENT_TRANSFERRED: 'Department transfer',
  DETAILS_REOPENED: 'Employee details reopened',
  DETAILS_CLOSED: 'Employee details closed',
  DESIGNATION_CHANGED: 'Designation changed',
  PROBATION_EXTENDED: 'Probation extended',
  EXIT_STARTED: 'Exit started',
  EXIT_CANCELLED: 'Exit withdrawn',
  SETTLEMENT_STARTED: 'Settlement started',
  EXITED: 'Left',
};

/** Notice of N days from a resignation ends N − 1 days later (the resignation day counts). */
export const suggestedLastDay = (resignedOn: string, noticeDays: number): string =>
  addDays(resignedOn, Math.max(0, noticeDays - 1));

const when = (d: number) =>
  d === 0
    ? 'today'
    : d > 0
      ? `in ${d} day${d === 1 ? '' : 's'}`
      : `${-d} day${d === -1 ? '' : 's'} ago`;

/** "Probation ends in 10 days", "Settlement due: left 2 days ago". */
export function alertText(a: Pick<LifecycleAlertDto, 'kind' | 'daysLeft'>): string {
  switch (a.kind) {
    case 'PROBATION_ENDING':
      return `Probation ends ${when(a.daysLeft)}`;
    case 'PROBATION_OVERDUE':
      return `Probation ended ${when(a.daysLeft)}: confirm or extend`;
    case 'CONTRACT_ENDING':
      return a.daysLeft < 0
        ? `Contract ended ${when(a.daysLeft)}`
        : `Contract ends ${when(a.daysLeft)}`;
    case 'LEAVING':
      return `Leaving ${when(a.daysLeft)}`;
    case 'SETTLEMENT_DUE':
      return `Left ${when(a.daysLeft)}: final settlement due`;
  }
}
