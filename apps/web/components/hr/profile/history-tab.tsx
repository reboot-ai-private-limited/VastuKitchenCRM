'use client';

import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { usePersonLifecycle } from '@/lib/api/hr-lifecycle';
import { useLoans } from '@/lib/api/hr-loans';
import { useEmployeeSalary } from '@/lib/api/hr-salary';
import { formatDay, formatINR } from '@/lib/format';
import { rupeesOf } from '@/lib/hr-salary';
import { Pager } from './pager';

interface Item {
  date: string;
  kind: 'JOB' | 'PAY' | 'LOAN';
  title: string;
  detail: string;
}

const LIFE: Record<string, string> = {
  PROBATION_CONFIRMED: 'Confirmed after probation',
  DETAILS_REOPENED: 'Employee details reopened',
  DETAILS_CLOSED: 'Employee details closed',
  DESIGNATION_CHANGED: 'Designation changed',
  DEPARTMENT_TRANSFERRED: 'Department transfer',
  PROBATION_EXTENDED: 'Probation extended',
  EXIT_STARTED: 'Resignation or exit started',
  EXIT_CANCELLED: 'Exit cancelled',
  SETTLEMENT_STARTED: 'Final settlement started',
  EXITED: 'Left the company',
};
const DOT = { JOB: 'bg-primary', PAY: 'bg-amber-500', LOAN: 'bg-emerald-500' } as const;
const FILTERS = [
  ['ALL', 'Everything'],
  ['JOB', 'Job'],
  ['PAY', 'Salary'],
  ['LOAN', 'Loans'],
] as const;

/** One timeline: joining, probation, salary revisions, loans and advances, leaving. Newest first. */
export function HistoryTab({ userId, joiningDate, canSalary }: { userId: string; joiningDate: string | null; canSalary: boolean }) {
  const life = usePersonLifecycle(userId);
  const salary = useEmployeeSalary(userId);
  const loans = useLoans({ userId });
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('ALL');
  const [page, setPage] = useState(1);
  if (life.isPending || (canSalary && (salary.isPending || loans.isPending))) return <Skeleton className="h-40 w-full" />;
  if (life.isError) return <ErrorState error={life.error} onRetry={() => life.refetch()} />;

  const items: Item[] = [];
  if (joiningDate) items.push({ date: joiningDate, kind: 'JOB', title: 'Joined', detail: '' });
  for (const e of life.data.events) {
    items.push({ date: e.date, kind: 'JOB', title: LIFE[e.type] ?? e.type.replaceAll('_', ' ').toLowerCase(), detail: [e.note, e.byName ? `by ${e.byName}` : ''].filter(Boolean).join(' · ') });
  }
  if (life.data.probationEndsOn && !life.data.confirmedOn) items.push({ date: life.data.probationEndsOn, kind: 'JOB', title: 'Probation ends', detail: 'Not confirmed yet' });
  if (canSalary) {
    for (const r of salary.data?.revisions ?? []) {
      items.push({ date: r.effectiveFrom, kind: 'PAY', title: `Salary set to ${rupeesOf(r.breakdown.monthly.gross)} a month`, detail: [`${r.templateName}`, `CTC ${formatINR(r.ctcAnnual)} a year`, r.note ?? '', r.createdByName ? `by ${r.createdByName}` : ''].filter(Boolean).join(' · ') });
    }
    for (const l of loans.data ?? []) {
      const what = l.kind === 'ADVANCE' ? 'Advance' : 'Loan';
      items.push({ date: l.issuedOn, kind: 'LOAN', title: `${what} of ${formatINR(l.amount)} given`, detail: [l.status === 'CLOSED' ? 'Closed' : l.outstanding > 0 ? `${formatINR(l.outstanding)} still owed` : 'Paid back', l.note ?? ''].filter(Boolean).join(' · ') });
    }
  }
  const all = items.sort((a, b) => b.date.localeCompare(a.date));
  const rows = filter === 'ALL' ? all : all.filter((i) => i.kind === filter);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.filter(([k]) => canSalary || k === 'ALL' || k === 'JOB').map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => (setFilter(k), setPage(1))}
            className={`rounded-md border px-2.5 py-1 text-xs ${k === filter ? 'bg-accent text-accent-foreground font-medium' : 'text-muted-foreground bg-card'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nothing recorded yet.</p>
      ) : (
        <>
          <ol className="relative space-y-4 border-l pl-5">
            {rows.slice((page - 1) * 12, page * 12).map((i, n) => (
              <li key={`${i.date}-${i.title}-${n}`} className="relative">
                <span className={`absolute -left-[1.6rem] top-1.5 size-2.5 rounded-full ${DOT[i.kind]}`} />
                <p className="text-sm font-medium">{i.title}</p>
                <p className="text-muted-foreground text-xs">{[formatDay(i.date), i.detail].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ol>
          <Pager page={page} total={rows.length} onPage={setPage} />
        </>
      )}
    </div>
  );
}
